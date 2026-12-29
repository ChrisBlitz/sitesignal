-- M15: sending reports.
--
-- A send is written down, with the exact email and the copy of each lead, before
-- anything leaves. Its id is the key the email provider uses to refuse a second
-- copy. Leads count as delivered only once the provider has accepted the email,
-- and every time recorded here comes from this database's clock.
--
-- Nothing here changes or deletes existing rows.

-- ------------------------------------------------------------------- Records

-- No foreign keys to companies or leads: these records outlive what they describe.
create table public.report_sends (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  period_starts_on date not null,
  period_next_starts_on date not null,
  -- 3 is the top-up.
  number int not null check (number between 1 and 3),
  lead_count int not null check (lead_count > 0),
  recipient_email text not null check (not private.is_blank(recipient_email)),
  subject text not null check (not private.is_blank(subject)),
  html text not null check (not private.is_blank(html)),
  body_text text not null check (not private.is_blank(body_text)),
  intro text,
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  attempts int not null default 0,
  -- An attempt has started and its result isn't recorded yet.
  attempt_open boolean not null default false,
  first_attempt_at timestamptz,
  last_attempt_at timestamptz,
  -- Set while the provider may hold the email: it can't then be called unsent
  -- just because a later attempt is refused.
  may_have_left boolean not null default false,
  uncertain_before boolean not null default false,
  last_error text check (last_error is null or length(last_error) <= 500),
  provider_message_id text unique,
  created_at timestamptz not null default clock_timestamp(),
  created_by uuid,
  created_by_email text not null default '',
  sent_at timestamptz,
  -- Filled when an admin settles an unconfirmed send by hand.
  resolved_by_email text,
  resolution_note text check (resolution_note is null or length(resolution_note) <= 500),
  constraint report_sends_sent check ((status = 'sent') = (sent_at is not null))
);
-- One unfinished send per company, so two clicks can't start two.
create unique index report_sends_one_open_idx on public.report_sends (company_id)
  where status = 'sending';
create index report_sends_company_idx on public.report_sends (company_id, created_at desc);

create table public.report_send_items (
  send_id uuid not null references public.report_sends (id),
  assignment_id uuid not null,
  lead_id uuid not null,
  -- The lead exactly as the email describes it, and as the customer will keep it.
  lead jsonb not null,
  primary key (send_id, assignment_id)
);
create index report_send_items_assignment_idx on public.report_send_items (assignment_id);
create index report_send_items_lead_idx on public.report_send_items (lead_id);

-- What the provider reports afterwards, kept once each.
create table public.email_events (
  event_id text primary key,
  message_id text not null,
  kind text not null check (kind in (
    'delivered', 'delayed', 'bounced', 'complained', 'failed', 'suppressed')),
  detail text check (detail is null or length(detail) <= 500),
  at timestamptz not null,
  received_at timestamptz not null default clock_timestamp()
);
create index email_events_message_idx on public.email_events (message_id);

/* What was about to be sent never changes, and a finished send is final. */
create function private.guard_send() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.status <> 'sending'
     or (new.id, new.company_id, new.period_starts_on, new.period_next_starts_on, new.number,
         new.lead_count, new.recipient_email, new.subject, new.html, new.body_text, new.intro,
         new.created_at, new.created_by, new.created_by_email)
        is distinct from
        (old.id, old.company_id, old.period_starts_on, old.period_next_starts_on, old.number,
         old.lead_count, old.recipient_email, old.subject, old.html, old.body_text, old.intro,
         old.created_at, old.created_by, old.created_by_email) then
    raise exception 'History cannot be changed' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;

create trigger report_sends_permanent before update or delete on public.report_sends
  for each row execute function private.guard_send();
create trigger report_sends_no_truncate before truncate on public.report_sends
  for each statement execute function public.refuse_history_change();
create trigger report_send_items_permanent before update or delete on public.report_send_items
  for each row execute function public.refuse_history_change();
create trigger report_send_items_no_truncate before truncate on public.report_send_items
  for each statement execute function public.refuse_history_change();
create trigger email_events_permanent before update or delete on public.email_events
  for each row execute function public.refuse_history_change();
create trigger email_events_no_truncate before truncate on public.email_events
  for each statement execute function public.refuse_history_change();

alter table public.report_sends enable row level security;
alter table public.report_send_items enable row level security;
alter table public.email_events enable row level security;
revoke all on public.report_sends, public.report_send_items, public.email_events
  from anon, authenticated;
grant select on public.report_sends, public.report_send_items, public.email_events
  to authenticated;
revoke insert, update, delete, truncate
  on public.report_sends, public.report_send_items, public.email_events from service_role;
grant select on public.report_sends, public.report_send_items, public.email_events
  to service_role;

do $$
declare
  target text;
begin
  foreach target in array array['report_sends', 'report_send_items', 'email_events'] loop
    execute format(
      'create policy "admins read" on public.%I for select to authenticated '
      'using ((select private.is_admin()))', target);
    execute format(
      'create policy "live session only" on public.%I as restrictive for all to authenticated '
      'using ((select private.session_is_live())) with check ((select private.session_is_live()))',
      target);
  end loop;
end $$;

-- -------------------------------------------- Leads that are on their way out

/* In a send that isn't settled yet: the company may already have it. */
create function private.in_flight(p_assignment_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.report_send_items i join public.report_sends s on s.id = i.send_id
     where i.assignment_id = p_assignment_id and s.status = 'sending');
$$;

/* As before, counting a lead on its way out as delivered: it can't be set aside. */
create or replace function private.lead_was_delivered(p_lead_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.lead_assignments a
     where a.lead_id = p_lead_id
       and (a.delivered_at is not null or private.in_flight(a.id)));
$$;

/* As before, and nothing in a send can be changed or taken away until it is settled. */
create or replace function private.guard_delivery() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'INSERT' and old.delivered_at is not null then
    raise exception 'delivered_final' using errcode = 'check_violation';
  end if;
  if tg_op <> 'INSERT' and private.in_flight(old.id) then
    raise exception 'in_flight' using errcode = 'check_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if new.delivered_at is not null and new.delivered is null then
    new.delivered := private.lead_as_sent(new.lead_id);
  end if;
  return new;
end $$;

/* As before, leaving alone what is on its way out. */
create or replace function private.release_assignments(p_lead_id uuid, p_company_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  found_row record;
begin
  for found_row in
    select a.id, a.lead_id, a.company_id,
           case
             when l.invalidated_at is not null then 'lead_incorrect'
             when l.qualified_at is null then 'lead_returned'
             when c.blocked_at is not null then 'company_blocked'
             when not private.company_covers(a.company_id, a.lead_id) then 'outside_service_area'
             when not private.company_does(a.company_id, a.lead_id) then 'wrong_specialty'
           end as why
      from public.lead_assignments a
      join public.leads l on l.id = a.lead_id
      join public.companies c on c.id = a.company_id
     where a.delivered_at is null
       and not private.in_flight(a.id)
       and (a.lead_id = p_lead_id or a.company_id = p_company_id)
     order by a.id
       for update of a
  loop
    continue when found_row.why is null;
    delete from public.lead_assignments a where a.id = found_row.id;
    perform private.record_assignment_event(
      found_row.lead_id, found_row.company_id, 'removed', found_row.why);
  end loop;
end $$;

/* Takes back an assignment that hasn't been sent. Returns removed, stale, delivered or sending. */
create or replace function private.remove_assignment(p_assignment_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  target public.lead_assignments;
begin
  if not private.is_admin() or not private.session_is_live() then
    raise exception 'Only admins can remove assignments' using errcode = 'insufficient_privilege';
  end if;
  select * into target from public.lead_assignments a where a.id = p_assignment_id;
  if not found then
    return 'stale';
  end if;
  perform 1 from public.leads l where l.id = target.lead_id for update;
  select * into target from public.lead_assignments a where a.id = p_assignment_id for update;
  if not found then
    return 'stale';
  end if;
  if target.delivered_at is not null then
    return 'delivered';
  end if;
  if private.in_flight(target.id) then
    return 'sending';
  end if;
  delete from public.lead_assignments a where a.id = p_assignment_id;
  perform private.record_assignment_event(
    target.lead_id, target.company_id, 'removed', 'removed_by_admin');
  return 'removed';
end $$;

-- ------------------------------------------------------- What would be sent

/* As before, without what is already on its way out. */
create or replace function private.report_items(p_company_id uuid)
returns table (assignment_id uuid, lead_id uuid, lead jsonb, problem text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query
  select a.id, a.lead_id, private.lead_as_sent(a.lead_id),
         coalesce(private.lead_problem(a.lead_id),
                  private.company_problem(a.lead_id, a.company_id, now()))
    from public.lead_assignments a
   where a.company_id = p_company_id and a.delivered_at is null
     and not private.in_flight(a.id)
   order by a.assigned_at, a.id;
end $$;

/* As before, without counting what is already on its way out. */
create or replace function private.report_companies(p_company_id uuid)
returns table (
  company_id uuid, name text, recipient_name text, recipient_email text, anchor_date date,
  access text, blocked boolean, onboarded boolean, reports_sent int, delivered_leads int,
  ready_leads int, held_leads int
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query
  select c.id, c.name, coalesce(u.name, ''), coalesce(u.email, ''), s.anchor_date,
         private.subscription_access(c.id, now()),
         c.blocked_at is not null, c.onboarded_at is not null,
         coalesce(g.reports_sent, 0), coalesce(g.delivered_leads, 0),
         w.ready, w.held
    from public.companies c
    left join public.company_subscriptions s on s.company_id = c.id
    -- One user per company for now.
    left join lateral (
      select p.name, p.email from public.company_memberships m
        join public.users p on p.id = m.user_id
       where m.company_id = c.id order by p.email limit 1
    ) u on true
    left join lateral private.period_progress(c.id, now()) g on true
    cross join lateral (
      select count(*) filter (where h.problem is null)::int as ready,
             count(*) filter (where h.problem is not null)::int as held
        from (
          select coalesce(private.lead_problem(a.lead_id),
                          private.company_problem(a.lead_id, c.id, now())) as problem
            from public.lead_assignments a
           where a.company_id = c.id and a.delivered_at is null and not private.in_flight(a.id)
        ) h
    ) w
   where case when p_company_id is null then s.company_id is not null else c.id = p_company_id end
   order by lower(c.name), c.id;
end $$;

/*
 * Everything the next email is made from, read in one go, with a fingerprint of
 * it. A send is refused when the fingerprint the admin saw no longer matches.
 */
create function private.report_draft(p_company_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  draft jsonb;
begin
  perform private.require_admin();
  select jsonb_build_object(
           'recipientName', c.recipient_name,
           'recipientEmail', c.recipient_email,
           'intro', coalesce(r.intro, ''),
           'version', coalesce(r.version, 0),
           'items', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'assignmentId', i.assignment_id, 'leadId', i.lead_id,
                      'lead', i.lead, 'problem', i.problem) order by i.n)
               from private.report_items(p_company_id)
                    with ordinality as i(assignment_id, lead_id, lead, problem, n)), '[]'))
    into draft
    from private.report_companies(p_company_id) c
    left join public.reports r on r.company_id = c.company_id;
  if draft is null then
    return null;
  end if;
  -- Held leads aren't in the email, so they don't change its fingerprint.
  return draft || jsonb_build_object('fingerprint', md5(jsonb_build_array(
    draft -> 'recipientName', draft -> 'recipientEmail', draft -> 'intro',
    coalesce((select jsonb_agg(item) from jsonb_array_elements(draft -> 'items') item
               where item ->> 'problem' is null), '[]'))::text));
end $$;

-- ------------------------------------------------------------------ Sending

/*
 * Writes down what is about to be sent. Returns {"result": started, "id"}, or
 * why not: in_flight, not_due, nothing, no_recipient, changed or gone. The email
 * passed in must be the one built from the draft with this fingerprint.
 */
create function private.begin_report_send(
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

  select b.starts_on, b.next_starts_on into period
    from public.company_subscriptions s
   cross join lateral private.billing_period(s.anchor_date, clock_timestamp()) b
   where s.company_id = p_company_id;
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
    subject, html, body_text, intro, created_by, created_by_email)
  values (
    p_company_id, period.starts_on, period.next_starts_on,
    coalesce(progress.reports_sent, 0) + 1, ready, draft ->> 'recipientEmail',
    p_subject, p_html, p_text, nullif(draft ->> 'intro', ''), auth.uid(),
    coalesce((select u.email from public.users u where u.id = auth.uid()), ''))
  returning id into new_id;
  insert into public.report_send_items (send_id, assignment_id, lead_id, lead)
  select new_id, (item ->> 'assignmentId')::uuid, (item ->> 'leadId')::uuid, item -> 'lead'
    from jsonb_array_elements(draft -> 'items') item
   where item ->> 'problem' is null;
  return jsonb_build_object('result', 'started', 'id', new_id);
end $$;

/*
 * Takes the next attempt at a send. Returns {"result": claimed, to, subject,
 * html, text}, or busy, expired, held or gone. The provider forgets a key after
 * 24 hours, so after 23 nothing is sent again.
 */
create function private.claim_send(p_send_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  target public.report_sends;
begin
  perform private.require_admin();
  select * into target from public.report_sends s where s.id = p_send_id for update;
  if not found or target.status <> 'sending' then
    return jsonb_build_object('result', 'gone');
  end if;
  if target.attempt_open and target.last_attempt_at > clock_timestamp() - interval '1 minute' then
    return jsonb_build_object('result', 'busy');
  end if;
  if target.first_attempt_at < clock_timestamp() - interval '23 hours' then
    return jsonb_build_object('result', 'expired');
  end if;
  -- A retry may be the first time the email really leaves, so it is checked again.
  if target.attempts > 0 and exists (
    select 1 from public.report_send_items i
     where i.send_id = p_send_id
       and coalesce(private.lead_problem(i.lead_id),
                    private.company_problem(i.lead_id, target.company_id, clock_timestamp()))
           is not null
  ) then
    return jsonb_build_object('result', 'held');
  end if;
  update public.report_sends set
    attempts = attempts + 1, attempt_open = true,
    first_attempt_at = coalesce(first_attempt_at, clock_timestamp()),
    last_attempt_at = clock_timestamp(),
    uncertain_before = may_have_left, may_have_left = true
   where id = p_send_id;
  return jsonb_build_object(
    'result', 'claimed', 'to', target.recipient_email, 'subject', target.subject,
    'html', target.html, 'text', target.body_text);
end $$;

/* Delivers every lead of a send, as written down, at one instant. */
create function private.deliver_send(p_send_id uuid, p_at timestamptz, p_message_id text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  target public.report_sends;
begin
  update public.report_sends set
    status = 'sent', sent_at = p_at, provider_message_id = p_message_id,
    attempt_open = false, last_error = null
   where id = p_send_id returning * into target;
  update public.lead_assignments a set delivered_at = p_at, delivered = i.lead
    from public.report_send_items i
   where i.send_id = p_send_id and a.id = i.assignment_id;
  -- The introduction has gone. One written since is kept.
  update public.reports r set intro = null, version = r.version + 1
   where r.company_id = target.company_id and r.intro = target.intro;
end $$;

/* The provider accepted the email. Returns sent or gone. */
create function private.record_send_accepted(p_send_id uuid, p_message_id text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  target public.report_sends;
begin
  perform private.require_admin();
  if private.is_blank(p_message_id) then
    raise exception 'The provider''s message id is needed' using errcode = 'check_violation';
  end if;
  select * into target from public.report_sends s where s.id = p_send_id for update;
  if not found or target.status = 'failed' or target.attempts = 0 then
    return 'gone';
  end if;
  if target.status = 'sent' then
    return 'sent';
  end if;
  perform private.deliver_send(p_send_id, clock_timestamp(), p_message_id);
  return 'sent';
end $$;

/*
 * An attempt didn't succeed. p_rejected means the provider said it did not take
 * the email. Returns failed (nothing left, the leads are free again),
 * unconfirmed or gone.
 */
create function private.record_send_failure(p_send_id uuid, p_error text, p_rejected boolean)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  target public.report_sends;
  failed boolean;
begin
  perform private.require_admin();
  select * into target from public.report_sends s where s.id = p_send_id for update;
  if not found or target.status <> 'sending' then
    return 'gone';
  end if;
  failed := coalesce(p_rejected, false) and not target.uncertain_before;
  update public.report_sends set
    status = case when failed then 'failed' else 'sending' end,
    attempt_open = false, last_error = left(p_error, 500),
    may_have_left = case when p_rejected then target.uncertain_before else true end
   where id = p_send_id;
  if failed then
    perform private.release_assignments(null, target.company_id);
    return 'failed';
  end if;
  return 'unconfirmed';
end $$;

/*
 * An admin settles an unconfirmed send after checking with the provider. Sent is
 * timed at the last attempt, from this database's clock. Returns saved, busy or
 * gone.
 */
create function private.resolve_send(p_send_id uuid, p_sent boolean, p_note text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  target public.report_sends;
  note text := btrim(coalesce(p_note, ''), e' \t\r\n');
begin
  perform private.require_admin();
  if p_sent is null or private.is_blank(note) or length(note) > 500 then
    raise exception 'Say how you checked, in up to 500 characters'
      using errcode = 'check_violation';
  end if;
  select * into target from public.report_sends s where s.id = p_send_id for update;
  if not found or target.status <> 'sending' then
    return 'gone';
  end if;
  if target.attempt_open and target.last_attempt_at > clock_timestamp() - interval '1 minute' then
    return 'busy';
  end if;
  update public.report_sends set
    resolution_note = note,
    resolved_by_email = coalesce((select u.email from public.users u where u.id = auth.uid()), '')
   where id = p_send_id;
  if p_sent then
    -- Never attempted means it can't have gone.
    if target.last_attempt_at is null then
      raise exception 'This report was never attempted' using errcode = 'check_violation';
    end if;
    perform private.deliver_send(p_send_id, target.last_attempt_at, null);
  else
    update public.report_sends set status = 'failed', attempt_open = false where id = p_send_id;
    perform private.release_assignments(null, target.company_id);
  end if;
  return 'saved';
end $$;

-- --------------------------------------------------- What the provider says

create extension if not exists pgcrypto with schema extensions;

/*
 * The webhook's signing secret, so the database can check signatures itself and
 * the app needs no privileged key. No API role can read it.
 */
create table private.email_webhook (
  one boolean primary key default true check (one),
  secret text not null
);
alter table private.email_webhook enable row level security;
revoke all on private.email_webhook from public, anon, authenticated, service_role;

/* Run once when the webhook is set up, with scripts/set-webhook-secret.mjs. */
create function private.set_email_webhook_secret(p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_secret is null or p_secret !~ '^whsec_[A-Za-z0-9+/]{16,}={0,2}$' then
    raise exception 'That is not a webhook signing secret' using errcode = 'check_violation';
  end if;
  insert into private.email_webhook (secret) values (p_secret)
  on conflict (one) do update set secret = excluded.secret;
end $$;

/*
 * Open to anyone, believed only with the provider's signature over this exact
 * body, made in the last five minutes. Returns recorded, ignored, bad_signature,
 * bad_event or not_set_up. A repeated event is kept once.
 */
create function private.receive_email_event(
  p_event_id text, p_timestamp text, p_signature text, p_payload text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  signing text;
  expected text;
  body jsonb;
  kind text;
  message text;
  happened timestamptz;
begin
  select w.secret into signing from private.email_webhook w;
  if signing is null then
    return 'not_set_up';
  end if;
  if p_event_id is null or p_signature is null or p_payload is null
     or length(p_event_id) not between 1 and 200 or length(p_payload) > 100000
     or p_timestamp is null or p_timestamp !~ '^[0-9]{1,12}$' then
    return 'bad_signature';
  end if;
  expected := 'v1,' || encode(extensions.hmac(
    convert_to(p_event_id || '.' || p_timestamp || '.' || p_payload, 'UTF8'),
    decode(substr(signing, 7), 'base64'), 'sha256'), 'base64');
  if not expected = any (string_to_array(p_signature, ' '))
     or abs(extract(epoch from clock_timestamp()) - p_timestamp::bigint) > 300 then
    return 'bad_signature';
  end if;

  begin
    body := p_payload::jsonb;
    happened := (body ->> 'created_at')::timestamptz;
  exception when others then
    return 'bad_event';
  end;
  kind := case body ->> 'type'
    when 'email.delivered' then 'delivered'
    when 'email.delivery_delayed' then 'delayed'
    when 'email.bounced' then 'bounced'
    when 'email.complained' then 'complained'
    when 'email.failed' then 'failed'
    when 'email.suppressed' then 'suppressed'
  end;
  message := body -> 'data' ->> 'email_id';
  if kind is null or message is null or happened is null then
    return 'ignored';
  end if;
  insert into public.email_events (event_id, message_id, kind, detail, at)
  values (p_event_id, message, kind, left(body -> 'data' -> 'bounce' ->> 'message', 500), happened)
  on conflict (event_id) do nothing;
  return 'recorded';
end $$;

-- ------------------------------------------------------------------ Wrappers

create function public.report_draft(p_company_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select private.report_draft(p_company_id);
$$;
create function public.begin_report_send(
  p_company_id uuid, p_fingerprint text, p_subject text, p_html text, p_text text
) returns jsonb language sql security invoker set search_path = '' as $$
  select private.begin_report_send(p_company_id, p_fingerprint, p_subject, p_html, p_text);
$$;
create function public.claim_send(p_send_id uuid) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.claim_send(p_send_id);
$$;
create function public.record_send_accepted(p_send_id uuid, p_message_id text) returns text
language sql security invoker set search_path = '' as $$
  select private.record_send_accepted(p_send_id, p_message_id);
$$;
create function public.record_send_failure(p_send_id uuid, p_error text, p_rejected boolean)
returns text language sql security invoker set search_path = '' as $$
  select private.record_send_failure(p_send_id, p_error, p_rejected);
$$;
create function public.resolve_send(p_send_id uuid, p_sent boolean, p_note text) returns text
language sql security invoker set search_path = '' as $$
  select private.resolve_send(p_send_id, p_sent, p_note);
$$;
create function public.receive_email_event(
  p_event_id text, p_timestamp text, p_signature text, p_payload text
) returns text language sql security invoker set search_path = '' as $$
  select private.receive_email_event(p_event_id, p_timestamp, p_signature, p_payload);
$$;
create function public.set_email_webhook_secret(p_secret text) returns void
language sql security invoker set search_path = '' as $$
  select private.set_email_webhook_secret(p_secret);
$$;

revoke execute on function
  private.guard_send(), private.in_flight(uuid), private.report_draft(uuid),
  private.begin_report_send(uuid, text, text, text, text), private.claim_send(uuid),
  private.deliver_send(uuid, timestamptz, text), private.record_send_accepted(uuid, text),
  private.record_send_failure(uuid, text, boolean), private.resolve_send(uuid, boolean, text),
  private.receive_email_event(text, text, text, text),
  private.set_email_webhook_secret(text),
  public.report_draft(uuid), public.begin_report_send(uuid, text, text, text, text),
  public.claim_send(uuid), public.record_send_accepted(uuid, text),
  public.record_send_failure(uuid, text, boolean), public.resolve_send(uuid, boolean, text),
  public.receive_email_event(text, text, text, text), public.set_email_webhook_secret(text)
from public, anon, authenticated;

grant execute on function
  private.report_draft(uuid), private.begin_report_send(uuid, text, text, text, text),
  private.claim_send(uuid), private.record_send_accepted(uuid, text),
  private.record_send_failure(uuid, text, boolean), private.resolve_send(uuid, boolean, text),
  public.report_draft(uuid), public.begin_report_send(uuid, text, text, text, text),
  public.claim_send(uuid), public.record_send_accepted(uuid, text),
  public.record_send_failure(uuid, text, boolean), public.resolve_send(uuid, boolean, text)
to authenticated;

-- The webhook arrives with no signed-in user. The signature is its proof.
grant usage on schema private to anon;
grant execute on function
  private.receive_email_event(text, text, text, text),
  public.receive_email_event(text, text, text, text)
to anon;

grant execute on function
  private.set_email_webhook_secret(text), public.set_email_webhook_secret(text)
to service_role;
