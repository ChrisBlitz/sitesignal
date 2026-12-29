-- M11: matching. A qualified lead goes to up to three eligible companies.
--
-- Every rule is checked here, under a row lock on the lead. A delivered lead
-- keeps its copy as sent and can't be taken back. Nothing delivers a lead yet:
-- sending arrives with reports.
--
-- Nothing here changes or deletes existing rows.

-- ------------------------------------------------------------ Subscriptions

-- Payment fills this in from M17. No signed-in user can write it.
create table public.company_subscriptions (
  company_id uuid primary key references public.companies (id) on delete cascade,
  status text not null check (status in ('active', 'past_due', 'canceled')),
  -- Billing periods are counted from this New York calendar day.
  anchor_date date not null,
  paid_through timestamptz,
  past_due_since timestamptz,
  updated_at timestamptz not null default now(),
  constraint company_subscriptions_past_due check (status = 'past_due' or past_due_since is null),
  constraint company_subscriptions_canceled check (status <> 'canceled' or paid_through is not null)
);
create trigger company_subscriptions_updated_at before update on public.company_subscriptions
  for each row execute function public.set_updated_at();

-- -------------------------------------------------------------- Assignments

create table public.lead_assignments (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete restrict,
  company_id uuid not null references public.companies (id) on delete restrict,
  -- No foreign key on who: the record must outlive the account.
  assigned_by uuid not null,
  assigned_by_email text not null default '',
  assigned_at timestamptz not null default clock_timestamp(),
  -- One instant for everything sent in one report.
  delivered_at timestamptz,
  -- The lead exactly as sent to this company. Written once.
  delivered jsonb,
  constraint lead_assignments_once unique (lead_id, company_id),
  constraint lead_assignments_delivered check ((delivered_at is null) = (delivered is null))
);
create index lead_assignments_company_idx on public.lead_assignments (company_id);

create table public.assignment_events (
  id bigint generated always as identity primary key,
  -- No foreign keys: the history must outlive what it describes.
  lead_id uuid not null,
  company_id uuid not null,
  kind text not null check (kind in ('assigned', 'removed')),
  reason text not null default '' check (reason in (
    '', 'removed_by_admin', 'lead_incorrect', 'lead_returned', 'company_blocked',
    'outside_service_area', 'wrong_specialty'
  )),
  actor_id uuid,
  actor_email text not null default '',
  at timestamptz not null default clock_timestamp()
);
create index assignment_events_lead_idx on public.assignment_events (lead_id, id);

-- The server key can set a subscription. It can only read the rest.
grant select, insert, update, delete on public.company_subscriptions to service_role;
revoke insert, update, delete, truncate on public.lead_assignments from service_role;
revoke insert, update, delete, truncate on public.assignment_events from service_role;
grant select on public.lead_assignments, public.assignment_events to service_role;
create trigger assignment_events_permanent before update or delete on public.assignment_events
  for each row execute function public.refuse_history_change();
create trigger assignment_events_no_truncate before truncate on public.assignment_events
  for each statement execute function public.refuse_history_change();

-- -------------------------------------------------------------------- Access

alter table public.company_subscriptions enable row level security;
alter table public.lead_assignments enable row level security;
alter table public.assignment_events enable row level security;
revoke all on public.company_subscriptions, public.lead_assignments, public.assignment_events
  from anon, authenticated;
grant select on public.company_subscriptions, public.lead_assignments, public.assignment_events
  to authenticated;

do $$
declare
  target text;
begin
  foreach target in array array['company_subscriptions', 'lead_assignments', 'assignment_events'] loop
    execute format(
      'create policy "admins read" on public.%I for select to authenticated '
      'using ((select private.is_admin()))', target);
    execute format(
      'create policy "live session only" on public.%I as restrictive for all to authenticated '
      'using ((select private.session_is_live())) with check ((select private.session_is_live()))',
      target);
  end loop;
end $$;

-- ------------------------------------------------------- Delivery is final

create function private.lead_was_delivered(p_lead_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.lead_assignments a
     where a.lead_id = p_lead_id and a.delivered_at is not null);
$$;

/* What a company receives. Contacts are the verified ones only. */
create function private.lead_as_sent(p_lead_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'businessName', l.business_name, 'businessType', l.business_type,
    'permitNumber', p.permit_number, 'authority', i.name, 'sourceUrl', p.source_url,
    'address', p.address, 'city', p.city, 'county', c.name,
    'projectType', p.project_type, 'issueDate', p.issue_date,
    'reason', l.reason, 'evidenceSource', l.evidence_source,
    'evidenceDetail', l.evidence_detail, 'askForTitle', l.ask_for_title,
    'details', l.details,
    'contacts', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'type', k.type, 'value', k.value, 'checkedAt', k.checked_at) order by k.type), '[]')
        from public.lead_contacts k where k.lead_id = l.id and k.state = 'verified'))
    from public.leads l
    join public.permits p on p.id = l.main_permit_id
    join public.counties c on c.id = p.county_id
    join public.permit_authorities i on i.id = p.issuing_authority_id
   where l.id = p_lead_id;
$$;

/* Holds whoever writes: the copy is taken at delivery and then never changes. */
create function private.guard_delivery() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'INSERT' and old.delivered_at is not null then
    raise exception 'delivered_final' using errcode = 'check_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if new.delivered_at is not null and new.delivered is null then
    new.delivered := private.lead_as_sent(new.lead_id);
  end if;
  return new;
end $$;

create trigger lead_assignments_delivery before insert or update or delete on public.lead_assignments
  for each row execute function private.guard_delivery();

/* A delivered lead marked incorrect stays incorrect. */
create function private.guard_delivered_lead() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.invalidated_at is not null and new.invalidated_at is null
     and private.lead_was_delivered(old.id) then
    raise exception 'delivered_final' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger leads_guard_delivered before update of invalidated_at on public.leads
  for each row execute function private.guard_delivered_lead();

/* A delivered lead was a real opportunity: it can be fixed or marked incorrect, not set aside. */
create function private.guard_delivered_permit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.research_status in ('early_watch', 'not_relevant') and exists (
    select 1 from public.lead_permits lp
     where lp.permit_id = new.id and private.lead_was_delivered(lp.lead_id)
  ) then
    raise exception 'delivered_final' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger permits_guard_delivered before update of research_status on public.permits
  for each row execute function private.guard_delivered_permit();

/* An incorrect lead returning to "qualified" is not a new qualification. */
create or replace function private.refuse_duplicate_qualification() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.research_status = 'qualified' and exists (
    select 1 from public.lead_permits lp join public.leads l on l.id = lp.lead_id
     where lp.permit_id = new.id and l.invalidated_at is null
       and private.is_duplicate_lead(lp.lead_id)
  ) then
    raise exception 'duplicate_lead' using errcode = 'unique_violation';
  end if;
  return new;
end $$;

-- ---------------------------------------------------- Subscription and period

/* The same rules as subscriptionAccess in src/lib/billing; a test holds them together. */
create function private.subscription_access(p_company_id uuid, p_now timestamptz) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case s.status
      when 'active' then 'active'
      when 'canceled' then case when p_now < s.paid_through then 'active' else 'none' end
      else case
        when (p_now at time zone 'America/New_York')::date
             <= (s.past_due_since at time zone 'America/New_York')::date + 7 then 'grace'
        else 'paused'
      end
    end
      from public.company_subscriptions s where s.company_id = p_company_id), 'none');
$$;

/*
 * The billing period that holds p_now, as periodContaining in src/lib/billing
 * does: months are counted from the anchor, so the 31st comes back after a
 * shorter month. No row before the anchor.
 */
create function private.billing_period(p_anchor date, p_now timestamptz)
returns table (starts_on date, next_starts_on date)
language sql immutable security definer set search_path = '' as $$
  with today as (select (p_now at time zone 'America/New_York')::date as day),
  months as (
    select day,
           ((extract(year from day) - extract(year from p_anchor)) * 12
             + extract(month from day) - extract(month from p_anchor))::int as n
      from today where day >= p_anchor
  ),
  period as (
    select case when (p_anchor + make_interval(months => n))::date > day then n - 1 else n end as n
      from months
  )
  select (p_anchor + make_interval(months => n))::date,
         (p_anchor + make_interval(months => n + 1))::date
    from period;
$$;

/* What a company has had in its current period. Incorrect leads don't count. */
create function private.period_progress(p_company_id uuid, p_now timestamptz)
returns table (reports_sent int, delivered_leads int, days_left int)
language sql stable security definer set search_path = '' as $$
  with period as (
    select b.starts_on, b.next_starts_on
      from public.company_subscriptions s
     cross join lateral private.billing_period(s.anchor_date, p_now) b
     where s.company_id = p_company_id
  )
  select count(distinct a.delivered_at)::int,
         count(a.id) filter (where l.invalidated_at is null)::int,
         (select p.next_starts_on - (p_now at time zone 'America/New_York')::date from period p)
    from period p
    join public.lead_assignments a
      on a.company_id = p_company_id
     and a.delivered_at >= (p.starts_on::timestamp at time zone 'America/New_York')
     and a.delivered_at < (p.next_starts_on::timestamp at time zone 'America/New_York')
    join public.leads l on l.id = a.lead_id;
$$;

-- ------------------------------------------------------------------- Rules

create function private.company_covers(p_company_id uuid, p_lead_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.leads l
      join public.permits p on p.id = l.main_permit_id
      join public.company_counties x on x.county_id = p.county_id
     where l.id = p_lead_id and x.company_id = p_company_id);
$$;

create function private.company_does(p_company_id uuid, p_lead_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.leads l
      join public.company_specialties s on s.company_id = p_company_id
       and s.specialty = case
             when l.business_type in ('medical_office', 'dental_office') then 'medical'
             else 'office'
           end
     where l.id = p_lead_id);
$$;

/* Why this company can't be given this lead, or null when it can. */
create function private.assignment_problem(p_lead_id uuid, p_company_id uuid, p_now timestamptz)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  lead public.leads;
  company public.companies;
  access text;
  progress record;
begin
  select * into lead from public.leads l where l.id = p_lead_id;
  select * into company from public.companies c where c.id = p_company_id;
  if lead.qualified_at is null or lead.invalidated_at is not null then
    return 'lead_not_qualified';
  end if;
  if not exists (
    select 1 from public.permits p join public.counties c on c.id = p.county_id
     where p.id = lead.main_permit_id and c.is_live
  ) then
    return 'county_not_live';
  end if;
  if private.is_duplicate_lead(p_lead_id) then
    return 'duplicate_lead';
  end if;
  if exists (
    select 1 from public.lead_assignments a
     where a.lead_id = p_lead_id and a.company_id = p_company_id
  ) then
    return 'already_assigned';
  end if;
  if (select count(*) from public.lead_assignments a where a.lead_id = p_lead_id) >= 3 then
    return 'lead_full';
  end if;
  if company.blocked_at is not null then
    return 'company_blocked';
  end if;
  if company.onboarded_at is null then
    return 'setup_incomplete';
  end if;
  if not private.company_covers(p_company_id, p_lead_id) then
    return 'outside_service_area';
  end if;
  access := private.subscription_access(p_company_id, p_now);
  if access = 'none' then
    return 'no_subscription';
  end if;
  if access = 'paused' then
    return 'subscription_paused';
  end if;
  if not private.company_does(p_company_id, p_lead_id) then
    return 'wrong_specialty';
  end if;
  -- Two reports a period, plus the top-up report while short of six.
  select * into progress from private.period_progress(p_company_id, p_now);
  if progress.reports_sent >= 3
     or (progress.reports_sent = 2 and progress.delivered_leads >= 6) then
    return 'reports_sent';
  end if;
  return null;
end $$;

-- ------------------------------------------------------- Assign and remove

create function private.record_assignment_event(
  p_lead_id uuid, p_company_id uuid, p_kind text, p_reason text
) returns void
language sql security definer set search_path = '' as $$
  insert into public.assignment_events (lead_id, company_id, kind, reason, actor_id, actor_email)
  values (
    p_lead_id, p_company_id, p_kind, p_reason, auth.uid(),
    coalesce((select u.email from public.users u where u.id = auth.uid()), ''));
$$;

/*
 * The one way to assign. Returns assigned, stale, or why not. p_version is the
 * lead's updated_at as the admin saw it.
 */
create function private.assign_lead(p_lead_id uuid, p_company_id uuid, p_version timestamptz)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  lead public.leads;
  claim record;
  problem text;
begin
  if not private.is_admin() or not private.session_is_live() then
    raise exception 'Only admins can assign leads' using errcode = 'insufficient_privilege';
  end if;
  select * into lead from public.leads l where l.id = p_lead_id;
  if not found then
    return 'stale';
  end if;
  -- Locks the permits and the lead, as every change to a lead does.
  select * into claim from private.claim_research(lead.main_permit_id, p_version);
  if not claim.ok or claim.lead_id is distinct from p_lead_id then
    return 'stale';
  end if;
  -- A block or a settings change waits, then removes what no longer fits.
  perform 1 from public.companies c where c.id = p_company_id for share;
  if not found then
    return 'stale';
  end if;
  problem := private.assignment_problem(p_lead_id, p_company_id, clock_timestamp());
  if problem is not null then
    return problem;
  end if;
  insert into public.lead_assignments (lead_id, company_id, assigned_by, assigned_by_email)
  values (p_lead_id, p_company_id, auth.uid(),
          coalesce((select u.email from public.users u where u.id = auth.uid()), ''));
  perform private.record_assignment_event(p_lead_id, p_company_id, 'assigned', '');
  return 'assigned';
end $$;

/* Takes back an assignment that hasn't been sent. Returns removed, stale or delivered. */
create function private.remove_assignment(p_assignment_id uuid) returns text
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
  delete from public.lead_assignments a where a.id = p_assignment_id;
  perform private.record_assignment_event(
    target.lead_id, target.company_id, 'removed', 'removed_by_admin');
  return 'removed';
end $$;

-- ------------------------------------------------------ Automatic removal

/*
 * Frees the spot of any unsent assignment whose lead or company no longer
 * qualifies, and records why. A lapsed subscription removes nothing: sending
 * has to check it.
 */
create function private.release_assignments(p_lead_id uuid, p_company_id uuid) returns void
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

/* Run when the transaction ends, so a change that swaps choices isn't judged halfway. */
create function private.release_after_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  changed jsonb := to_jsonb(coalesce(new, old));
  one uuid;
begin
  if tg_table_name = 'leads' then
    perform private.release_assignments((changed ->> 'id')::uuid, null);
  elsif tg_table_name = 'permits' then
    for one in
      select lp.lead_id from public.lead_permits lp where lp.permit_id = (changed ->> 'id')::uuid
    loop
      perform private.release_assignments(one, null);
    end loop;
  elsif tg_table_name = 'companies' then
    perform private.release_assignments(null, (changed ->> 'id')::uuid);
  else
    perform private.release_assignments(null, (changed ->> 'company_id')::uuid);
  end if;
  return null;
end $$;

create constraint trigger leads_release_assignments
  after update of qualified_at, invalidated_at, main_permit_id, business_type on public.leads
  deferrable initially deferred for each row execute function private.release_after_change();
create constraint trigger permits_release_assignments
  after update of county_id on public.permits
  deferrable initially deferred for each row execute function private.release_after_change();
create constraint trigger companies_release_assignments
  after update of blocked_at on public.companies
  deferrable initially deferred for each row execute function private.release_after_change();
create constraint trigger company_counties_release_assignments
  after update or delete on public.company_counties
  deferrable initially deferred for each row execute function private.release_after_change();
create constraint trigger company_specialties_release_assignments
  after update or delete on public.company_specialties
  deferrable initially deferred for each row execute function private.release_after_change();

-- ------------------------------------------------------ The Matching screen

/* Every company, with what stands between it and this lead. */
create function private.matching_companies(p_lead_id uuid)
returns table (
  company_id uuid, name text, counties text[], specialties text[], problem text,
  assignment_id uuid, assigned_at timestamptz, delivered_at timestamptz,
  delivered_leads int, waiting_leads int, days_left int
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() or not private.session_is_live() then
    raise exception 'Only admins can match leads' using errcode = 'insufficient_privilege';
  end if;
  return query
  select c.id, c.name,
         array(select k.name from public.company_counties x
                 join public.counties k on k.id = x.county_id
                where x.company_id = c.id order by k.name),
         array(select s.specialty from public.company_specialties s
                where s.company_id = c.id order by s.specialty),
         private.assignment_problem(p_lead_id, c.id, now()),
         a.id, a.assigned_at, a.delivered_at,
         coalesce(g.delivered_leads, 0),
         (select count(*)::int from public.lead_assignments w
           where w.company_id = c.id and w.delivered_at is null),
         g.days_left
    from public.companies c
    left join public.lead_assignments a on a.company_id = c.id and a.lead_id = p_lead_id
    left join lateral private.period_progress(c.id, now()) g on true
   order by lower(c.name), c.id;
end $$;

-- ------------------------------------------------- Decisions on delivered leads

/* As before, except that a delivered lead can't be set aside. */
create or replace function private.set_research_aside(
  p_permit_id uuid, p_version timestamptz, p_status text, p_values jsonb
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  claim record;
  why text;
  recheck date;
begin
  select * into claim from private.claim_research(p_permit_id, p_version);
  if p_status is null or p_status not in ('early_watch', 'not_relevant') then
    raise exception 'Unknown status' using errcode = 'check_violation';
  end if;
  why := btrim(coalesce(
    p_values ->> case p_status when 'early_watch' then 'waitingReason' else 'reason' end, ''));
  if private.is_blank(why) or length(why) > 500 then
    raise exception 'Give a reason of up to 500 characters' using errcode = 'check_violation';
  end if;
  if not claim.ok then
    return 'stale';
  end if;
  if private.lead_was_delivered(claim.lead_id) then
    return 'delivered';
  end if;
  if exists (
    select 1 from public.permits p
     where p.id = any (claim.permits)
       and (p.removed_at is not null
            or p.research_status not in ('new', 'in_research', 'early_watch', 'not_relevant'))
  ) or not exists (select 1 from public.permits p where p.id = p_permit_id) then
    return 'locked';
  end if;

  delete from public.early_watch w where w.permit_id = any (claim.permits);
  if p_status = 'early_watch' then
    recheck := (p_values ->> 'recheckOn')::date;
    if recheck is null or recheck < (now() at time zone 'America/New_York')::date then
      raise exception 'Choose a date to check again, today or later' using errcode = 'check_violation';
    end if;
    insert into public.early_watch (permit_id, waiting_reason, estimated_opening, recheck_on, created_by)
    values (
      coalesce((select l.main_permit_id from public.leads l where l.id = claim.lead_id), p_permit_id),
      why, btrim(coalesce(p_values ->> 'estimatedOpening', '')), recheck, auth.uid());
  end if;

  update public.permits set research_status = p_status where id = any (claim.permits);
  update public.leads set updated_at = now() where id = claim.lead_id;
  perform private.record_lead_event(claim.lead_id, claim.permits, p_status, why);
  return 'saved';
end $$;

/*
 * As before, except that a delivered lead marked incorrect can't be reopened.
 * Returns saved, stale, locked or delivered.
 */
create or replace function private.reopen_research(p_permit_id uuid, p_version timestamptz, p_reason text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  claim record;
  why text := btrim(coalesce(p_reason, ''));
  was_qualified boolean;
begin
  select * into claim from private.claim_research(p_permit_id, p_version);
  if length(why) > 500 then
    raise exception 'Give a reason of up to 500 characters' using errcode = 'check_violation';
  end if;
  if not claim.ok then
    return 'stale';
  end if;
  if not exists (
    select 1 from public.permits p
     where p.id = p_permit_id and p.research_status in ('qualified', 'early_watch', 'not_relevant')
  ) then
    return 'locked';
  end if;
  if private.lead_was_delivered(claim.lead_id) and exists (
    select 1 from public.leads l where l.id = claim.lead_id and l.invalidated_at is not null
  ) then
    return 'delivered';
  end if;
  select exists (
    select 1 from public.leads l where l.id = claim.lead_id and l.qualified_at is not null
  ) into was_qualified;
  if was_qualified and private.is_blank(why) then
    raise exception 'Give a reason of up to 500 characters' using errcode = 'check_violation';
  end if;

  delete from public.early_watch w where w.permit_id = any (claim.permits);
  update public.leads set
    updated_at = now(), qualified_at = null, qualified_by = null,
    invalidated_at = null, invalidated_by = null, invalidated_reason = ''
   where id = claim.lead_id;
  update public.permits set research_status = 'in_research' where id = any (claim.permits);
  perform private.record_lead_event(claim.lead_id, claim.permits, 'reopened', why);
  return 'saved';
end $$;

/*
 * As before, and also for a delivered lead that is back in research: it goes
 * back to the qualification it was sent under, marked incorrect.
 */
create or replace function private.mark_lead_incorrect(p_lead_id uuid, p_version timestamptz, p_reason text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  lead public.leads;
  claim record;
  earlier record;
  why text := btrim(coalesce(p_reason, ''));
begin
  if not private.is_admin() then
    raise exception 'Only admins can research leads' using errcode = 'insufficient_privilege';
  end if;
  if private.is_blank(why) or length(why) > 500 then
    raise exception 'Give a reason of up to 500 characters' using errcode = 'check_violation';
  end if;
  select * into lead from public.leads l where l.id = p_lead_id;
  if not found then
    return 'stale';
  end if;
  select * into claim from private.claim_research(lead.main_permit_id, p_version);
  if not claim.ok or claim.lead_id is distinct from p_lead_id then
    return 'stale';
  end if;
  select * into lead from public.leads l where l.id = p_lead_id;
  if lead.invalidated_at is not null
     or (lead.qualified_at is null and not private.lead_was_delivered(p_lead_id)) then
    return 'stale';
  end if;

  if lead.qualified_at is null then
    select e.at, e.actor_id into earlier from public.lead_events e
     where e.lead_id = p_lead_id and e.kind = 'qualified' order by e.id desc limit 1;
    update public.leads set
      qualified_at = coalesce(earlier.at, now()),
      qualified_by = coalesce(earlier.actor_id, auth.uid()),
      invalidated_at = now(), invalidated_by = auth.uid(), invalidated_reason = why
     where id = p_lead_id;
    update public.permits set research_status = 'qualified' where id = any (claim.permits);
  else
    update public.leads set
      invalidated_at = now(), invalidated_by = auth.uid(), invalidated_reason = why
     where id = p_lead_id;
  end if;
  perform private.record_lead_event(p_lead_id, claim.permits, 'marked_incorrect', why);
  return 'saved';
end $$;

-- ------------------------------------------------------------------ Wrappers

create function public.assign_lead(p_lead_id uuid, p_company_id uuid, p_version timestamptz)
returns text language sql security invoker set search_path = '' as $$
  select private.assign_lead(p_lead_id, p_company_id, p_version);
$$;
create function public.remove_assignment(p_assignment_id uuid)
returns text language sql security invoker set search_path = '' as $$
  select private.remove_assignment(p_assignment_id);
$$;
create function public.matching_companies(p_lead_id uuid)
returns table (
  company_id uuid, name text, counties text[], specialties text[], problem text,
  assignment_id uuid, assigned_at timestamptz, delivered_at timestamptz,
  delivered_leads int, waiting_leads int, days_left int
)
language sql stable security invoker set search_path = '' as $$
  select * from private.matching_companies(p_lead_id);
$$;

revoke execute on function
  private.lead_was_delivered(uuid), private.lead_as_sent(uuid), private.guard_delivery(),
  private.guard_delivered_lead(), private.guard_delivered_permit(),
  private.subscription_access(uuid, timestamptz), private.billing_period(date, timestamptz),
  private.period_progress(uuid, timestamptz), private.company_covers(uuid, uuid),
  private.company_does(uuid, uuid), private.assignment_problem(uuid, uuid, timestamptz),
  private.record_assignment_event(uuid, uuid, text, text),
  private.assign_lead(uuid, uuid, timestamptz), private.remove_assignment(uuid),
  private.release_assignments(uuid, uuid), private.release_after_change(),
  private.matching_companies(uuid),
  public.assign_lead(uuid, uuid, timestamptz), public.remove_assignment(uuid),
  public.matching_companies(uuid)
from public, anon;

grant execute on function
  private.assign_lead(uuid, uuid, timestamptz), private.remove_assignment(uuid),
  private.matching_companies(uuid),
  public.assign_lead(uuid, uuid, timestamptz), public.remove_assignment(uuid),
  public.matching_companies(uuid)
to authenticated;
