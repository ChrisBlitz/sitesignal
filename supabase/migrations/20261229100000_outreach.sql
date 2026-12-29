-- M13: what a company did with a lead it was sent, and disputes about it.
--
-- Everything hangs off the company's own sent assignment. Customers write only
-- through the functions below, and the company always comes from the session.
-- Admins see statuses and disputes, never notes.
--
-- Nothing here changes or deletes existing rows.

-- ------------------------------------------------------------------- Tables

-- No foreign keys: these are records, and must outlive what they describe.

-- Every status a company has given a lead. The newest is the current one.
create table public.lead_status_events (
  id bigint generated always as identity primary key,
  assignment_id uuid not null,
  company_id uuid not null,
  status text not null check (status in (
    'not_contacted', 'contacted', 'responded', 'interested', 'quote_requested', 'won', 'lost',
    'not_a_fit')),
  actor_id uuid,
  at timestamptz not null default clock_timestamp()
);
create index lead_status_events_assignment_idx on public.lead_status_events (assignment_id, id);

create table public.lead_notes (
  id bigint generated always as identity primary key,
  assignment_id uuid not null,
  company_id uuid not null,
  body text not null check (length(body) <= 2000 and not private.is_blank(body)),
  author_id uuid,
  at timestamptz not null default clock_timestamp()
);
create index lead_notes_assignment_idx on public.lead_notes (assignment_id, id);

-- One per company and lead. Decided once.
create table public.lead_disputes (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null unique,
  company_id uuid not null,
  lead_id uuid not null,
  reason text not null check (length(reason) <= 1000 and not private.is_blank(reason)),
  opened_by uuid,
  opened_at timestamptz not null default clock_timestamp(),
  outcome text check (outcome in ('confirmed', 'rejected')),
  -- Written by the admin for the customer to read.
  message text check (message is null or (length(message) <= 500 and not private.is_blank(message))),
  decided_by uuid,
  decided_by_email text,
  decided_at timestamptz,
  constraint lead_disputes_decided check (
    num_nonnulls(outcome, message, decided_by, decided_by_email, decided_at) in (0, 5))
);
create index lead_disputes_open_idx on public.lead_disputes (opened_at) where outcome is null;

-- A dispute can be decided, once. Nothing else about it changes.
create function private.guard_dispute() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.outcome is not null
     or (new.id, new.assignment_id, new.company_id, new.lead_id, new.reason, new.opened_by,
         new.opened_at)
        is distinct from
        (old.id, old.assignment_id, old.company_id, old.lead_id, old.reason, old.opened_by,
         old.opened_at) then
    raise exception 'History cannot be changed' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;

create trigger lead_disputes_permanent before update or delete on public.lead_disputes
  for each row execute function private.guard_dispute();
create trigger lead_disputes_no_truncate before truncate on public.lead_disputes
  for each statement execute function public.refuse_history_change();
create trigger lead_status_events_permanent before update or delete on public.lead_status_events
  for each row execute function public.refuse_history_change();
create trigger lead_status_events_no_truncate before truncate on public.lead_status_events
  for each statement execute function public.refuse_history_change();
create trigger lead_notes_permanent before update or delete on public.lead_notes
  for each row execute function public.refuse_history_change();
create trigger lead_notes_no_truncate before truncate on public.lead_notes
  for each statement execute function public.refuse_history_change();

-- -------------------------------------------------------------------- Access

alter table public.lead_status_events enable row level security;
alter table public.lead_notes enable row level security;
alter table public.lead_disputes enable row level security;
revoke all on public.lead_status_events, public.lead_notes, public.lead_disputes
  from anon, authenticated;
grant select on public.lead_status_events, public.lead_notes, public.lead_disputes to authenticated;
revoke insert, update, delete, truncate
  on public.lead_status_events, public.lead_notes, public.lead_disputes from service_role;
grant select on public.lead_status_events, public.lead_notes, public.lead_disputes to service_role;

create policy "read own company or as admin" on public.lead_status_events
  for select to authenticated
  using (company_id in (select private.my_company_ids()) or (select private.is_admin()));
-- Notes are the company's private record: no policy lets an admin read them.
create policy "read own company" on public.lead_notes
  for select to authenticated using (company_id in (select private.my_company_ids()));
-- A dispute row names the admin who decided it, so customers read theirs through my_leads().
create policy "admins read" on public.lead_disputes
  for select to authenticated using ((select private.is_admin()));

do $$
declare
  target text;
begin
  foreach target in array array['lead_status_events', 'lead_notes', 'lead_disputes'] loop
    execute format(
      'create policy "live session only" on public.%I as restrictive for all to authenticated '
      'using ((select private.session_is_live())) with check ((select private.session_is_live()))',
      target);
  end loop;
end $$;

-- ------------------------------------------------------------------- Helpers

create function private.current_status(p_assignment_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select e.status from public.lead_status_events e
      where e.assignment_id = p_assignment_id order by e.id desc limit 1),
    'not_contacted');
$$;

/* Through day 14 after delivery, in New York, as canDispute in src/lib/billing. */
create function private.dispute_window_open(p_delivered_at timestamptz, p_now timestamptz)
returns boolean
language sql immutable security definer set search_path = '' as $$
  select p_now >= p_delivered_at
     and (p_now at time zone 'America/New_York')::date
         <= (p_delivered_at at time zone 'America/New_York')::date + 14;
$$;

/*
 * The signed-in company's own sent assignment, locked so that two saves take
 * turns. No row for anyone else's, an unsent one, or an ended session.
 */
create function private.my_sent_assignment(p_id uuid) returns public.lead_assignments
language plpgsql security definer set search_path = '' as $$
declare
  target public.lead_assignments;
begin
  if private.session_is_live() then
    select * into target from public.lead_assignments a
     where a.id = p_id and a.delivered_at is not null
       and a.company_id in (select private.my_company_ids())
       for update;
  end if;
  return target;
end $$;

-- ----------------------------------------------------------- Customer writes

/*
 * p_from is the status the caller saw, so a slow or stale save can't overwrite a
 * newer one. Returns {"result": saved | stale | not_found, "current": status}.
 */
create function private.set_lead_status(p_id uuid, p_from text, p_to text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  target public.lead_assignments := private.my_sent_assignment(p_id);
  now_is text;
begin
  if target.id is null then
    return jsonb_build_object('result', 'not_found');
  end if;
  now_is := private.current_status(p_id);
  if now_is = p_to then
    return jsonb_build_object('result', 'saved', 'current', now_is);
  end if;
  if now_is is distinct from p_from then
    return jsonb_build_object('result', 'stale', 'current', now_is);
  end if;
  insert into public.lead_status_events (assignment_id, company_id, status, actor_id)
  values (p_id, target.company_id, p_to, auth.uid());
  return jsonb_build_object('result', 'saved', 'current', p_to);
end $$;

create function private.add_lead_note(p_id uuid, p_body text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  target public.lead_assignments := private.my_sent_assignment(p_id);
  note text := btrim(coalesce(p_body, ''), e' \t\r\n');
begin
  if target.id is null then
    return 'not_found';
  end if;
  insert into public.lead_notes (assignment_id, company_id, body, author_id)
  values (p_id, target.company_id, note, auth.uid());
  return 'saved';
end $$;

/* Returns opened, exists, incorrect, closed or not_found. */
create function private.open_dispute(p_id uuid, p_reason text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  target public.lead_assignments := private.my_sent_assignment(p_id);
begin
  if target.id is null then
    return 'not_found';
  end if;
  if exists (select 1 from public.lead_disputes d where d.assignment_id = p_id) then
    return 'exists';
  end if;
  -- It already doesn't count, so there is nothing to dispute.
  if exists (
    select 1 from public.leads l where l.id = target.lead_id and l.invalidated_at is not null
  ) then
    return 'incorrect';
  end if;
  if not private.dispute_window_open(target.delivered_at, clock_timestamp()) then
    return 'closed';
  end if;
  insert into public.lead_disputes (assignment_id, company_id, lead_id, reason, opened_by)
  values (p_id, target.company_id, target.lead_id,
          btrim(coalesce(p_reason, ''), e' \t\r\n'), auth.uid());
  return 'opened';
end $$;

-- -------------------------------------------------------------- Admin decides

/* Returns saved, or stale when it is gone or already decided. */
create function private.decide_dispute(p_dispute_id uuid, p_outcome text, p_message text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  target public.lead_disputes;
begin
  if not private.is_admin() or not private.session_is_live() then
    raise exception 'Only admins can decide disputes' using errcode = 'insufficient_privilege';
  end if;
  if p_outcome is null or p_outcome not in ('confirmed', 'rejected')
     or private.is_blank(p_message) or length(p_message) > 500 then
    raise exception 'Give a message of up to 500 characters' using errcode = 'check_violation';
  end if;
  select * into target from public.lead_disputes d where d.id = p_dispute_id for update;
  if not found or target.outcome is not null then
    return 'stale';
  end if;
  update public.lead_disputes set
    outcome = p_outcome, message = btrim(p_message, e' \t\r\n'), decided_by = auth.uid(),
    decided_by_email = coalesce((select u.email from public.users u where u.id = auth.uid()), ''),
    decided_at = clock_timestamp()
   where id = p_dispute_id;
  return 'saved';
end $$;

-- ------------------------------------------- A confirmed dispute doesn't count

/* As before, and leaving out what this company disputed successfully. */
create or replace function private.period_progress(p_company_id uuid, p_now timestamptz)
returns table (reports_sent int, delivered_leads int, days_left int)
language sql stable security definer set search_path = '' as $$
  with period as (
    select b.starts_on, b.next_starts_on
      from public.company_subscriptions s
     cross join lateral private.billing_period(s.anchor_date, p_now) b
     where s.company_id = p_company_id
  )
  select count(distinct a.delivered_at)::int,
         count(a.id) filter (where l.invalidated_at is null and not exists (
           select 1 from public.lead_disputes d
            where d.assignment_id = a.id and d.outcome = 'confirmed'))::int,
         (select p.next_starts_on - (p_now at time zone 'America/New_York')::date from period p)
    from period p
    join public.lead_assignments a
      on a.company_id = p_company_id
     and a.delivered_at >= (p.starts_on::timestamp at time zone 'America/New_York')
     and a.delivered_at < (p.next_starts_on::timestamp at time zone 'America/New_York')
    join public.leads l on l.id = a.lead_id;
$$;

-- --------------------------------------------------- What a customer is shown

drop function public.my_leads();
drop function private.my_leads();

/* As before, with the company's own status and dispute. Never who decided it. */
create function private.my_leads()
returns table (
  id uuid, delivered_at timestamptz, incorrect boolean,
  business_name text, business_type text, project_type text, city text, county text,
  permit_number text, issue_date date, has_phone boolean, has_email boolean, has_name boolean,
  search_text text, lead jsonb,
  status text, dispute_outcome text, dispute_reason text, dispute_message text,
  dispute_opened_at timestamptz, dispute_until date, can_dispute boolean
)
language sql stable security definer set search_path = '' as $$
  select a.id, a.delivered_at, l.invalidated_at is not null,
         a.delivered ->> 'businessName', a.delivered ->> 'businessType',
         a.delivered ->> 'projectType', a.delivered ->> 'city', a.delivered ->> 'county',
         a.delivered ->> 'permitNumber', (a.delivered ->> 'issueDate')::date,
         a.delivered -> 'contacts' @> '[{"type": "phone"}]',
         a.delivered -> 'contacts' @> '[{"type": "email"}]',
         coalesce(a.delivered -> 'details' -> 'decisionMaker' ->> 'value', '') <> '',
         lower(concat_ws(' ', a.delivered ->> 'businessName', a.delivered ->> 'city',
                         a.delivered ->> 'permitNumber', a.delivered ->> 'address')),
         a.delivered,
         private.current_status(a.id),
         case when d.id is null then null else coalesce(d.outcome, 'open') end,
         d.reason, d.message, d.opened_at,
         (a.delivered_at at time zone 'America/New_York')::date + 14,
         d.id is null and l.invalidated_at is null
           and private.dispute_window_open(a.delivered_at, now())
    from public.lead_assignments a
    join public.leads l on l.id = a.lead_id
    left join public.lead_disputes d on d.assignment_id = a.id
   where a.delivered_at is not null
     and a.company_id in (select private.my_company_ids())
     and private.session_is_live();
$$;

create function public.my_leads()
returns table (
  id uuid, delivered_at timestamptz, incorrect boolean,
  business_name text, business_type text, project_type text, city text, county text,
  permit_number text, issue_date date, has_phone boolean, has_email boolean, has_name boolean,
  search_text text, lead jsonb,
  status text, dispute_outcome text, dispute_reason text, dispute_message text,
  dispute_opened_at timestamptz, dispute_until date, can_dispute boolean
)
language sql stable security invoker set search_path = '' as $$
  select * from private.my_leads();
$$;

-- ------------------------------------------------------------------ Wrappers

create function public.set_lead_status(p_id uuid, p_from text, p_to text)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.set_lead_status(p_id, p_from, p_to);
$$;
create function public.add_lead_note(p_id uuid, p_body text)
returns text language sql security invoker set search_path = '' as $$
  select private.add_lead_note(p_id, p_body);
$$;
create function public.open_dispute(p_id uuid, p_reason text)
returns text language sql security invoker set search_path = '' as $$
  select private.open_dispute(p_id, p_reason);
$$;
create function public.decide_dispute(p_dispute_id uuid, p_outcome text, p_message text)
returns text language sql security invoker set search_path = '' as $$
  select private.decide_dispute(p_dispute_id, p_outcome, p_message);
$$;

revoke execute on function
  private.guard_dispute(), private.current_status(uuid),
  private.dispute_window_open(timestamptz, timestamptz), private.my_sent_assignment(uuid),
  private.set_lead_status(uuid, text, text), private.add_lead_note(uuid, text),
  private.open_dispute(uuid, text), private.decide_dispute(uuid, text, text),
  private.my_leads(), public.my_leads(), public.set_lead_status(uuid, text, text),
  public.add_lead_note(uuid, text), public.open_dispute(uuid, text),
  public.decide_dispute(uuid, text, text)
from public, anon;

grant execute on function
  private.set_lead_status(uuid, text, text), private.add_lead_note(uuid, text),
  private.open_dispute(uuid, text), private.decide_dispute(uuid, text, text),
  private.my_leads(), public.my_leads(), public.set_lead_status(uuid, text, text),
  public.add_lead_note(uuid, text), public.open_dispute(uuid, text),
  public.decide_dispute(uuid, text, text)
to authenticated;
