-- M25: what the pilot-readiness review found.
--
-- * A lead could be qualified from the research screen although another lead at
--   the location was recorded for the same business under another name.
-- * Some of the scheduled job's signatures never expired, and the one for its
--   notes didn't cover what was noted.
-- * A run that ran out of time left no trace of whom it left, and could leave
--   the same companies each time.
--
-- Nothing here changes or deletes existing rows.

/* Compares digests, so how long it takes says nothing about the signature. */
create or replace function private.proves(p_message text, p_proof text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select extensions.digest(p_proof, 'sha256') = extensions.digest(encode(extensions.hmac(
             convert_to(p_message, 'UTF8'), convert_to(s.secret, 'UTF8'), 'sha256'), 'hex'), 'sha256')
      from private.sending_secret s), false);
$$;

-- -------------------------------------------------------------- The duplicate

create or replace function private.qualify_lead(p_lead_id uuid, p_version timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  lead public.leads;
  claim record;
  missing text[];
  other uuid;
begin
  if not private.is_admin() then
    raise exception 'Only admins can qualify leads' using errcode = 'insufficient_privilege';
  end if;
  select * into lead from public.leads l where l.id = p_lead_id;
  if not found then
    return jsonb_build_object('status', 'stale');
  end if;
  select * into claim from private.claim_research(lead.main_permit_id, p_version);
  if not claim.ok or claim.lead_id is distinct from p_lead_id then
    return jsonb_build_object('status', 'stale');
  end if;
  select * into lead from public.leads l where l.id = p_lead_id;
  if exists (
    select 1 from public.permits p
     where p.id = any (claim.permits)
       and (p.removed_at is not null or p.research_status not in ('new', 'in_research'))
  ) then
    return jsonb_build_object('status', 'locked');
  end if;

  -- Two qualifications of one business take turns.
  perform private.lock_business(lead.business_name);
  missing := private.qualification_missing(p_lead_id);
  if cardinality(missing) > 0 then
    return jsonb_build_object('status', 'incomplete', 'missing', to_jsonb(missing));
  end if;
  if private.is_duplicate_lead(p_lead_id) then
    select found.id into other
      from private.conflicting_leads(lead.business_name, claim.permits, p_lead_id) as found (id)
      join public.leads l on l.id = found.id
     order by l.qualified_at nulls last, l.created_at, l.id
     limit 1;
    return jsonb_build_object('status', 'duplicate', 'leadId', other);
  end if;

  -- The same business under another of its recorded names. An admin who has
  -- found it to be a different one says so in the work queue.
  select c.signature::uuid into other from private.lead_concerns(p_lead_id) c
   where c.kind = 'other_name_duplicate'
     and not exists (
       select 1 from public.lead_concern_events e
        where e.lead_id = p_lead_id and e.kind = c.kind and e.signature = c.signature
          and e.action = 'reviewed')
   limit 1;
  if other is not null then
    return jsonb_build_object('status', 'duplicate_name', 'leadId', other);
  end if;

  update public.leads set qualified_at = now(), qualified_by = auth.uid() where id = p_lead_id;
  update public.permits set research_status = 'qualified' where id = any (claim.permits);
  perform private.record_lead_event(p_lead_id, claim.permits, 'qualified', '');
  return jsonb_build_object('status', 'qualified');
end $$;

-- ------------------------------------------------------------------ The job

alter table public.report_job_results drop constraint report_job_results_outcome_check;
alter table public.report_job_results add constraint report_job_results_outcome_check check (outcome in (
  'sent', 'unconfirmed', 'refused', 'nothing', 'not_allowed', 'gave_up', 'held', 'error', 'deferred'
));

create or replace function private.job_start(p_at bigint, p_proof text) returns jsonb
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
    -- Only what deciding needs: no names or addresses. Longest unattended first,
    -- so a company left over by one run goes first in the next.
    select coalesce(jsonb_agg(jsonb_build_object(
             'company_id', c.company_id, 'period_starts_at', c.period_starts_at,
             'period_ends_at', c.period_ends_at, 'access', c.access, 'blocked', c.blocked,
             'reports_sent', c.reports_sent, 'delivered_leads', c.delivered_leads) || jsonb_build_object(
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
                      = (clock_timestamp() at time zone 'America/New_York')::date))
             order by (
               select max(r.at) from public.report_job_results r
                where r.company_id = c.company_id and r.outcome <> 'deferred') nulls first,
               c.company_id), '[]')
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

create or replace function private.job_begin(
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
      || md5(md5(p_subject) || md5(p_html) || md5(p_text)),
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

/* Everything noted is signed, not only the run it belongs to. */
create or replace function private.job_note(
  p_run_id uuid, p_company_id uuid, p_outcome text, p_detail text, p_at bigint, p_proof text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.enter_report_job_at(
    'note.' || p_run_id || '.' || coalesce(p_company_id::text, '') || '.' || coalesce(p_outcome, '')
      || '.' || md5(coalesce(p_detail, '')),
    p_at, p_proof);
  if p_company_id is null then
    update public.report_job_runs set finished_at = clock_timestamp()
     where id = p_run_id and finished_at is null;
  else
    insert into public.report_job_results (run_id, company_id, outcome, detail)
    values (p_run_id, p_company_id, p_outcome, left(coalesce(p_detail, ''), 500));
  end if;
  perform private.leave_report_job();
end $$;

-- A send's steps: as before, and each call also carries a signature that expires.
drop function public.job_claim(uuid, text);
drop function public.job_accepted(uuid, text, text);
drop function public.job_failed(uuid, text, boolean, text);
alter function private.job_claim(uuid, text) rename to claim_as_job;
alter function private.job_accepted(uuid, text, text) rename to accept_as_job;
alter function private.job_failed(uuid, text, boolean, text) rename to fail_as_job;
revoke execute on function
  private.claim_as_job(uuid, text), private.accept_as_job(uuid, text, text),
  private.fail_as_job(uuid, text, boolean, text)
from public, anon, authenticated;

create function private.job_claim(p_send_id uuid, p_proof text, p_at bigint, p_job_proof text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.enter_report_job_at('claim.' || p_send_id, p_at, p_job_proof);
  return private.claim_as_job(p_send_id, p_proof);
end $$;

create function private.job_accepted(
  p_send_id uuid, p_message_id text, p_proof text, p_at bigint, p_job_proof text
) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform private.enter_report_job_at(
    'accepted.' || p_send_id || '.' || p_message_id, p_at, p_job_proof);
  return private.accept_as_job(p_send_id, p_message_id, p_proof);
end $$;

create function private.job_failed(
  p_send_id uuid, p_error text, p_rejected boolean, p_proof text, p_at bigint, p_job_proof text
) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform private.enter_report_job_at(
    'failed.' || p_send_id || '.' || p_rejected::text || '.' || md5(coalesce(p_error, '')),
    p_at, p_job_proof);
  return private.fail_as_job(p_send_id, p_error, p_rejected, p_proof);
end $$;

create function public.job_claim(p_send_id uuid, p_proof text, p_at bigint, p_job_proof text)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.job_claim(p_send_id, p_proof, p_at, p_job_proof);
$$;
create function public.job_accepted(
  p_send_id uuid, p_message_id text, p_proof text, p_at bigint, p_job_proof text
) returns text language sql security invoker set search_path = '' as $$
  select private.job_accepted(p_send_id, p_message_id, p_proof, p_at, p_job_proof);
$$;
create function public.job_failed(
  p_send_id uuid, p_error text, p_rejected boolean, p_proof text, p_at bigint, p_job_proof text
) returns text language sql security invoker set search_path = '' as $$
  select private.job_failed(p_send_id, p_error, p_rejected, p_proof, p_at, p_job_proof);
$$;

revoke execute on function
  private.job_claim(uuid, text, bigint, text),
  private.job_accepted(uuid, text, text, bigint, text),
  private.job_failed(uuid, text, boolean, text, bigint, text),
  public.job_claim(uuid, text, bigint, text),
  public.job_accepted(uuid, text, text, bigint, text),
  public.job_failed(uuid, text, boolean, text, bigint, text)
from public, anon, authenticated;
grant execute on function
  private.job_claim(uuid, text, bigint, text),
  private.job_accepted(uuid, text, text, bigint, text),
  private.job_failed(uuid, text, boolean, text, bigint, text),
  public.job_claim(uuid, text, bigint, text),
  public.job_accepted(uuid, text, text, bigint, text),
  public.job_failed(uuid, text, boolean, text, bigint, text)
to anon;
