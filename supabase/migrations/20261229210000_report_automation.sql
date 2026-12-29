-- M24: reports sent on schedule.
--
-- The scheduled job sends through the same functions an admin's send does, so
-- every eligibility rule, lock and record is the same. It has no signed-in user:
-- the database believes it only with a signature made with the sending secret,
-- which the app's server holds and no user does.
--
-- Off until an admin turns it on. Nothing here changes or deletes existing rows.

-- --------------------------------------------------------------------- Tables

create table public.report_automation (
  one boolean primary key default true check (one),
  enabled boolean not null default false,
  updated_by_email text not null default '',
  updated_at timestamptz not null default clock_timestamp()
);
insert into public.report_automation default values;

/* A company the job leaves alone. */
create table public.report_pauses (
  company_id uuid primary key references public.companies (id) on delete cascade,
  reason text not null check (length(reason) <= 500 and not private.is_blank(reason)),
  paused_by_email text not null default '',
  at timestamptz not null default clock_timestamp()
);

create table public.report_automation_events (
  id bigint generated always as identity primary key,
  -- No foreign keys: the history must outlive what it describes.
  kind text not null check (kind in ('enabled', 'disabled', 'paused', 'resumed', 'retry_allowed')),
  company_id uuid,
  reason text not null default '' check (length(reason) <= 500),
  actor_id uuid,
  actor_email text not null default '',
  at timestamptz not null default clock_timestamp()
);

create table public.report_job_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  -- Whether delivery was on when it ran.
  enabled boolean not null
);
create index report_job_runs_started_idx on public.report_job_runs (started_at desc);

create table public.report_job_results (
  id bigint generated always as identity primary key,
  run_id uuid not null references public.report_job_runs (id),
  company_id uuid not null,
  outcome text not null check (outcome in (
    'sent', 'unconfirmed', 'refused', 'nothing', 'not_allowed', 'gave_up', 'held', 'error'
  )),
  detail text not null default '' check (length(detail) <= 500),
  at timestamptz not null default clock_timestamp()
);
create index report_job_results_run_idx on public.report_job_results (run_id);
create index report_job_results_company_idx on public.report_job_results (company_id, at desc);

do $$
declare
  target text;
begin
  foreach target in array array[
    'report_automation', 'report_pauses', 'report_automation_events', 'report_job_runs',
    'report_job_results']
  loop
    execute format('alter table public.%I enable row level security', target);
    execute format('revoke all on public.%I from anon, authenticated', target);
    execute format('revoke insert, update, delete, truncate on public.%I from service_role', target);
    execute format('grant select on public.%I to authenticated, service_role', target);
    execute format(
      'create policy "admins read" on public.%I for select to authenticated using ((select private.is_admin()))',
      target);
    execute format(
      'create policy "live session only" on public.%I as restrictive for all to authenticated '
      'using ((select private.session_is_live())) with check ((select private.session_is_live()))',
      target);
  end loop;
end $$;

create trigger report_automation_events_permanent before update or delete on public.report_automation_events
  for each row execute function public.refuse_history_change();
create trigger report_automation_events_no_truncate before truncate on public.report_automation_events
  for each statement execute function public.refuse_history_change();

-- One report per company, period and number, whoever sends it. A failed one
-- left nothing behind, so it may be made again.
create unique index report_sends_once_idx on public.report_sends (company_id, period_starts_on, number)
  where status <> 'failed';

-- What the email's link names, so the preview and the email are the same.
alter table public.report_sends add column link_key text;

-- ------------------------------------------------------- Who may use the steps

/*
 * As before, or the scheduled job. The setting is local to one transaction and
 * only the job's functions below set it, after checking a signature.
 */
create or replace function private.require_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if current_setting('sitesignal.report_job', true) = 'on' then
    return;
  end if;
  if not private.is_admin() or not private.session_is_live() then
    raise exception 'Only admins can prepare reports' using errcode = 'insufficient_privilege';
  end if;
end $$;

/* Fails unless this message was signed with the sending secret. */
create function private.enter_report_job(p_message text, p_proof text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.proves(p_message, p_proof) then
    raise exception 'Only the scheduled job can do this' using errcode = 'insufficient_privilege';
  end if;
  perform set_config('sitesignal.report_job', 'on', true);
end $$;

create function private.leave_report_job() returns void
language sql security definer set search_path = '' as $$
  select set_config('sitesignal.report_job', '', true);
$$;

/* A signature over the time, good for five minutes. */
create function private.enter_report_job_at(p_action text, p_at bigint, p_proof text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_at is null or abs(extract(epoch from clock_timestamp()) - p_at) > 300 then
    raise exception 'Only the scheduled job can do this' using errcode = 'insufficient_privilege';
  end if;
  perform private.enter_report_job('job.' || p_action || '.' || p_at, p_proof);
end $$;

-- ------------------------------------------------------------------- The link

/* As before, keeping the key the email's link carries. */
create or replace function private.begin_report_send(
  p_company_id uuid, p_fingerprint text, p_subject text, p_html text, p_text text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  draft jsonb;
  period record;
  progress record;
  ready int;
  new_id uuid;
begin
  perform private.require_admin();
  -- Leads, then the company: the order assigning takes. A correction or a
  -- settings change waits until this is written down.
  perform 1 from public.leads l
    where l.id in (select a.lead_id from public.lead_assignments a
                    where a.company_id = p_company_id and a.delivered_at is null)
    order by l.id for share;
  perform 1 from public.companies c where c.id = p_company_id for no key update;
  if not found then
    return jsonb_build_object('result', 'gone');
  end if;
  if exists (
    select 1 from public.report_sends s where s.company_id = p_company_id and s.status = 'sending'
  ) then
    return jsonb_build_object('result', 'in_flight');
  end if;

  select (b.starts_at at time zone 'America/New_York')::date as starts_on,
         (b.ends_at at time zone 'America/New_York')::date as next_starts_on into period
    from private.current_period(p_company_id, clock_timestamp()) b;
  select * into progress from private.period_progress(p_company_id, clock_timestamp());
  if period.starts_on is null
     or private.subscription_access(p_company_id, clock_timestamp()) not in ('active', 'grace')
     or coalesce(progress.reports_sent, 0) >= 3
     or (progress.reports_sent = 2 and progress.delivered_leads >= 6) then
    return jsonb_build_object('result', 'not_due');
  end if;

  draft := private.report_draft(p_company_id);
  select count(*) into ready from jsonb_array_elements(draft -> 'items') item
   where item ->> 'problem' is null;
  if ready = 0 then
    return jsonb_build_object('result', 'nothing');
  end if;
  if private.is_blank(draft ->> 'recipientEmail') then
    return jsonb_build_object('result', 'no_recipient');
  end if;
  if draft ->> 'fingerprint' is distinct from p_fingerprint then
    return jsonb_build_object('result', 'changed');
  end if;

  insert into public.report_sends (
    company_id, period_starts_on, period_next_starts_on, number, lead_count, recipient_email,
    subject, html, body_text, intro, created_by, created_by_email, link_key)
  values (
    p_company_id, period.starts_on, period.next_starts_on,
    coalesce(progress.reports_sent, 0) + 1, ready, draft ->> 'recipientEmail',
    p_subject, p_html, p_text, nullif(draft ->> 'intro', ''), auth.uid(),
    case when current_setting('sitesignal.report_job', true) = 'on' then 'Automatic delivery'
         else coalesce((select u.email from public.users u where u.id = auth.uid()), '') end,
    p_fingerprint)
  returning id into new_id;
  insert into public.report_send_items (send_id, assignment_id, lead_id, lead)
  select new_id, (item ->> 'assignmentId')::uuid, (item ->> 'leadId')::uuid, item -> 'lead'
    from jsonb_array_elements(draft -> 'items') item
   where item ->> 'problem' is null;
  return jsonb_build_object('result', 'started', 'id', new_id);
end $$;

-- ------------------------------------------------------------------ The job

/*
 * Opens a run. Returns {"result": busy} while another is under way, else
 * {"result": started, "runId", "enabled", "companies", "retries"}. A run is
 * recorded even when delivery is off, so the schedule can be seen to work.
 */
create function private.job_start(p_at bigint, p_proof text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  on_ boolean;
  run uuid;
  found_companies jsonb := '[]';
  retries jsonb := '[]';
begin
  perform private.enter_report_job_at('start', p_at, p_proof);
  perform pg_advisory_xact_lock(hashtextextended('sitesignal.report_job', 0));
  if exists (
    select 1 from public.report_job_runs r
     where r.finished_at is null and r.started_at > clock_timestamp() - interval '10 minutes'
  ) then
    perform private.leave_report_job();
    return jsonb_build_object('result', 'busy');
  end if;
  select a.enabled into on_ from public.report_automation a;
  insert into public.report_job_runs (enabled) values (on_) returning id into run;

  if on_ then
    select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object(
             -- Refused this many times since an admin last stepped in.
             'refusals', (
               select count(*) from public.report_sends s
                where s.company_id = c.company_id and s.status = 'failed'
                  and s.created_by is null
                  and s.period_starts_on = (c.period_starts_at at time zone 'America/New_York')::date
                  and s.number = c.reports_sent + 1
                  and s.created_at > coalesce((
                    select max(e.at) from public.report_automation_events e
                     where e.company_id = c.company_id and e.kind in ('resumed', 'retry_allowed')),
                    '-infinity')),
             -- At most one automatic report a day.
             'sentToday', exists (
               select 1 from public.report_sends s
                where s.company_id = c.company_id and s.status = 'sent' and s.created_by is null
                  and (s.sent_at at time zone 'America/New_York')::date
                      = (clock_timestamp() at time zone 'America/New_York')::date))), '[]')
      into found_companies
      from private.report_companies(null) c
     where not exists (select 1 from public.report_pauses p where p.company_id = c.company_id)
       and not exists (
         select 1 from public.report_sends s
          where s.company_id = c.company_id and s.status = 'sending');

    -- Only its own unconfirmed sends, and only inside the provider's day of
    -- duplicate protection.
    select coalesce(jsonb_agg(jsonb_build_object('sendId', s.id, 'companyId', s.company_id)
             order by s.created_at), '[]')
      into retries
      from public.report_sends s
     where s.status = 'sending' and s.created_by is null and s.attempts < 6
       and coalesce(s.first_attempt_at, s.created_at) > clock_timestamp() - interval '23 hours'
       and not exists (select 1 from public.report_pauses p where p.company_id = s.company_id);
  end if;
  perform private.leave_report_job();
  return jsonb_build_object(
    'result', 'started', 'runId', run, 'enabled', on_,
    'companies', found_companies, 'retries', retries);
end $$;

create function private.job_draft(p_company_id uuid, p_at bigint, p_proof text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  draft jsonb;
begin
  perform private.enter_report_job_at('draft.' || p_company_id, p_at, p_proof);
  draft := private.report_draft(p_company_id);
  perform private.leave_report_job();
  return draft;
end $$;

/*
 * As begin_report_send, only while delivery is on, the company isn't paused, and
 * this is still the report the job decided was due. Also returns off or moved.
 */
create function private.job_begin(
  p_company_id uuid, p_number int, p_fingerprint text, p_subject text, p_html text, p_text text,
  p_at bigint, p_proof text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  sent int;
  answer jsonb;
begin
  -- The email is part of what is signed, so nothing else can be sent in its place.
  perform private.enter_report_job_at(
    'begin.' || p_company_id || '.' || p_number || '.' || p_fingerprint || '.'
      || md5(p_subject || p_html || p_text),
    p_at, p_proof);
  perform 1 from public.leads l
    where l.id in (select a.lead_id from public.lead_assignments a
                    where a.company_id = p_company_id and a.delivered_at is null)
    order by l.id for share;
  perform 1 from public.companies c where c.id = p_company_id for no key update;
  if not (select a.enabled from public.report_automation a for share)
     or exists (select 1 from public.report_pauses p where p.company_id = p_company_id) then
    answer := jsonb_build_object('result', 'off');
  else
    select coalesce(g.reports_sent, 0) into sent
      from (select 1) one
      left join lateral private.period_progress(p_company_id, clock_timestamp()) g on true;
    if sent + 1 <> p_number or exists (
      select 1 from public.report_sends s
       where s.company_id = p_company_id and s.status = 'sent' and s.created_by is null
         and (s.sent_at at time zone 'America/New_York')::date
             = (clock_timestamp() at time zone 'America/New_York')::date
    ) then
      answer := jsonb_build_object('result', 'moved');
    else
      answer := private.begin_report_send(p_company_id, p_fingerprint, p_subject, p_html, p_text);
    end if;
  end if;
  perform private.leave_report_job();
  return answer;
end $$;

/*
 * claim_send for the job. Also returns off. A send written down and never tried
 * is checked like a retry, since time has passed.
 */
create function private.job_claim(p_send_id uuid, p_proof text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  target public.report_sends;
  answer jsonb;
begin
  perform private.enter_report_job('claim.' || p_send_id, p_proof);
  select * into target from public.report_sends s where s.id = p_send_id for update;
  if not found or target.created_by is not null then
    answer := jsonb_build_object('result', 'gone');
  elsif not (select a.enabled from public.report_automation a)
     or exists (select 1 from public.report_pauses p where p.company_id = target.company_id) then
    answer := jsonb_build_object('result', 'off');
  elsif target.attempts = 0 and target.status = 'sending'
     and target.created_at < clock_timestamp() - interval '5 minutes' and exists (
       select 1 from public.report_send_items i
        where i.send_id = p_send_id
          and coalesce(private.lead_problem(i.lead_id),
                       private.company_problem(i.lead_id, target.company_id, clock_timestamp()))
              is not null) then
    answer := jsonb_build_object('result', 'held');
  else
    answer := private.claim_send(p_send_id, p_proof);
  end if;
  perform private.leave_report_job();
  return answer;
end $$;

create function private.job_accepted(p_send_id uuid, p_message_id text, p_proof text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  answer text;
begin
  perform private.enter_report_job('accepted.' || p_send_id || '.' || p_message_id, p_proof);
  answer := private.record_send_accepted(p_send_id, p_message_id, p_proof);
  perform private.leave_report_job();
  return answer;
end $$;

create function private.job_failed(p_send_id uuid, p_error text, p_rejected boolean, p_proof text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  answer text;
begin
  perform private.enter_report_job('failed.' || p_send_id || '.' || p_rejected::text, p_proof);
  answer := private.record_send_failure(p_send_id, p_error, p_rejected, p_proof);
  perform private.leave_report_job();
  return answer;
end $$;

/* What happened for one company, or, with no company, the end of the run. */
create function private.job_note(
  p_run_id uuid, p_company_id uuid, p_outcome text, p_detail text, p_at bigint, p_proof text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.enter_report_job_at('note.' || p_run_id, p_at, p_proof);
  if p_company_id is null then
    update public.report_job_runs set finished_at = clock_timestamp()
     where id = p_run_id and finished_at is null;
  else
    insert into public.report_job_results (run_id, company_id, outcome, detail)
    values (p_run_id, p_company_id, p_outcome, left(coalesce(p_detail, ''), 500));
  end if;
  perform private.leave_report_job();
end $$;

-- ------------------------------------------------------------- Admin controls

create function private.record_automation(p_kind text, p_company_id uuid, p_reason text) returns void
language sql security definer set search_path = '' as $$
  insert into public.report_automation_events (kind, company_id, reason, actor_id, actor_email)
  values (p_kind, p_company_id, coalesce(p_reason, ''), auth.uid(),
          coalesce((select u.email from public.users u where u.id = auth.uid()), ''));
$$;

/* Returns saved, or unchanged when it was already so. */
create function private.set_report_automation(p_enabled boolean, p_reason text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  why text := btrim(coalesce(p_reason, ''));
begin
  perform private.require_identity_admin();
  if p_enabled is null or private.is_blank(why) or length(why) > 500 then
    raise exception 'Say why, in up to 500 characters' using errcode = 'check_violation';
  end if;
  update public.report_automation set
    enabled = p_enabled, updated_at = clock_timestamp(),
    updated_by_email = coalesce((select u.email from public.users u where u.id = auth.uid()), '')
   where enabled <> p_enabled;
  if not found then
    return 'unchanged';
  end if;
  perform private.record_automation(case when p_enabled then 'enabled' else 'disabled' end, null, why);
  return 'saved';
end $$;

/* Returns saved, unchanged or gone. Resuming also forgives earlier refusals. */
create function private.set_report_pause(p_company_id uuid, p_paused boolean, p_reason text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  why text := btrim(coalesce(p_reason, ''));
begin
  perform private.require_identity_admin();
  if p_paused is null or private.is_blank(why) or length(why) > 500 then
    raise exception 'Say why, in up to 500 characters' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.companies c where c.id = p_company_id) then
    return 'gone';
  end if;
  if p_paused then
    insert into public.report_pauses (company_id, reason, paused_by_email)
    values (p_company_id, why,
            coalesce((select u.email from public.users u where u.id = auth.uid()), ''))
    on conflict do nothing;
  else
    delete from public.report_pauses where company_id = p_company_id;
  end if;
  if not found then
    return 'unchanged';
  end if;
  perform private.record_automation(
    case when p_paused then 'paused' else 'resumed' end, p_company_id, why);
  return 'saved';
end $$;

/* Lets the job try again after it gave up. The rules it sends under don't change. */
create function private.allow_report_retry(p_company_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_identity_admin();
  if not exists (select 1 from public.companies c where c.id = p_company_id) then
    return 'gone';
  end if;
  perform private.record_automation('retry_allowed', p_company_id, '');
  return 'saved';
end $$;

-- ------------------------------------------------------------ Customer reports

drop function public.my_reports();
drop function private.my_reports();

/*
 * As before, also saying when each was prepared, whether the email failed to
 * arrive, and the key its email links to.
 */
create function private.my_reports()
returns table (
  id uuid, sent_at timestamptz, number int, period_starts_on date, period_next_starts_on date,
  intro text, assignment_ids uuid[], period_leads int, prepared_at timestamptz,
  email_problem boolean, link_key text
)
language sql stable security definer set search_path = '' as $$
  with sent as (
    select s.id, s.company_id, s.sent_at, s.intro, s.created_at, s.provider_message_id, s.link_key,
           coalesce((b.starts_at at time zone 'America/New_York')::date, s.period_starts_on)
             as starts_on,
           coalesce((b.ends_at at time zone 'America/New_York')::date, s.period_next_starts_on)
             as next_starts_on
      from public.report_sends s
      left join lateral private.current_period(s.company_id, s.sent_at) b on true
     where s.status = 'sent'
       and s.company_id in (select private.my_company_ids())
       and private.session_is_live()
  )
  select r.id, r.sent_at,
         (row_number() over (partition by r.starts_on order by r.sent_at, r.id))::int,
         r.starts_on, r.next_starts_on, r.intro,
         array(select i.assignment_id
                 from public.report_send_items i
                 join public.lead_assignments a on a.id = i.assignment_id
                where i.send_id = r.id
                order by a.assigned_at, a.id),
         coalesce((select p.delivered_leads
                     from private.period_progress(r.company_id, r.sent_at) p), 0),
         r.created_at,
         exists (select 1 from public.email_events e
                  where e.message_id = r.provider_message_id
                    and e.kind in ('bounced', 'failed', 'suppressed')),
         r.link_key
    from sent r
   order by r.sent_at desc, r.id;
$$;
create function public.my_reports()
returns table (
  id uuid, sent_at timestamptz, number int, period_starts_on date, period_next_starts_on date,
  intro text, assignment_ids uuid[], period_leads int, prepared_at timestamptz,
  email_problem boolean, link_key text
)
language sql stable security invoker set search_path = '' as $$
  select * from private.my_reports();
$$;

-- ------------------------------------------------------------------- Wrappers

create function public.job_start(p_at bigint, p_proof text) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.job_start(p_at, p_proof);
$$;
create function public.job_draft(p_company_id uuid, p_at bigint, p_proof text) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.job_draft(p_company_id, p_at, p_proof);
$$;
create function public.job_begin(
  p_company_id uuid, p_number int, p_fingerprint text, p_subject text, p_html text, p_text text,
  p_at bigint, p_proof text
) returns jsonb language sql security invoker set search_path = '' as $$
  select private.job_begin(
    p_company_id, p_number, p_fingerprint, p_subject, p_html, p_text, p_at, p_proof);
$$;
create function public.job_claim(p_send_id uuid, p_proof text) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.job_claim(p_send_id, p_proof);
$$;
create function public.job_accepted(p_send_id uuid, p_message_id text, p_proof text) returns text
language sql security invoker set search_path = '' as $$
  select private.job_accepted(p_send_id, p_message_id, p_proof);
$$;
create function public.job_failed(p_send_id uuid, p_error text, p_rejected boolean, p_proof text)
returns text language sql security invoker set search_path = '' as $$
  select private.job_failed(p_send_id, p_error, p_rejected, p_proof);
$$;
create function public.job_note(
  p_run_id uuid, p_company_id uuid, p_outcome text, p_detail text, p_at bigint, p_proof text
) returns void language sql security invoker set search_path = '' as $$
  select private.job_note(p_run_id, p_company_id, p_outcome, p_detail, p_at, p_proof);
$$;
create function public.set_report_automation(p_enabled boolean, p_reason text) returns text
language sql security invoker set search_path = '' as $$
  select private.set_report_automation(p_enabled, p_reason);
$$;
create function public.set_report_pause(p_company_id uuid, p_paused boolean, p_reason text)
returns text language sql security invoker set search_path = '' as $$
  select private.set_report_pause(p_company_id, p_paused, p_reason);
$$;
create function public.allow_report_retry(p_company_id uuid) returns text
language sql security invoker set search_path = '' as $$
  select private.allow_report_retry(p_company_id);
$$;

revoke execute on function
  private.enter_report_job(text, text), private.leave_report_job(),
  private.enter_report_job_at(text, bigint, text), private.job_start(bigint, text),
  private.job_draft(uuid, bigint, text),
  private.job_begin(uuid, int, text, text, text, text, bigint, text), private.job_claim(uuid, text),
  private.job_accepted(uuid, text, text), private.job_failed(uuid, text, boolean, text),
  private.job_note(uuid, uuid, text, text, bigint, text),
  private.record_automation(text, uuid, text), private.set_report_automation(boolean, text),
  private.set_report_pause(uuid, boolean, text), private.allow_report_retry(uuid),
  private.my_reports(),
  public.job_start(bigint, text), public.job_draft(uuid, bigint, text),
  public.job_begin(uuid, int, text, text, text, text, bigint, text), public.job_claim(uuid, text),
  public.job_accepted(uuid, text, text), public.job_failed(uuid, text, boolean, text),
  public.job_note(uuid, uuid, text, text, bigint, text),
  public.set_report_automation(boolean, text), public.set_report_pause(uuid, boolean, text),
  public.allow_report_retry(uuid), public.my_reports()
from public, anon, authenticated;

-- The job arrives with no signed-in user. Its signature is its proof.
grant execute on function
  private.job_start(bigint, text), private.job_draft(uuid, bigint, text),
  private.job_begin(uuid, int, text, text, text, text, bigint, text), private.job_claim(uuid, text),
  private.job_accepted(uuid, text, text), private.job_failed(uuid, text, boolean, text),
  private.job_note(uuid, uuid, text, text, bigint, text),
  public.job_start(bigint, text), public.job_draft(uuid, bigint, text),
  public.job_begin(uuid, int, text, text, text, text, bigint, text), public.job_claim(uuid, text),
  public.job_accepted(uuid, text, text), public.job_failed(uuid, text, boolean, text),
  public.job_note(uuid, uuid, text, text, bigint, text)
to anon;

grant execute on function
  private.set_report_automation(boolean, text), private.set_report_pause(uuid, boolean, text),
  private.allow_report_retry(uuid), private.my_reports(),
  public.set_report_automation(boolean, text), public.set_report_pause(uuid, boolean, text),
  public.allow_report_retry(uuid), public.my_reports()
to authenticated;
