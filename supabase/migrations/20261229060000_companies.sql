-- M10: companies, onboarding, service areas, waitlist and the manual block.

-- ------------------------------------------------------------------ Columns

-- One column held three different facts. They are now kept, or worked out, separately.
alter table public.companies
  drop column status,
  add column onboarded_at timestamptz,
  -- The reason is not kept here: customers can read their own company row.
  add column blocked_at timestamptz;

alter table public.companies
  add constraint companies_name_visible check (not private.is_blank(name)) not valid,
  add constraint companies_website_visible
    check (website is null or not private.is_blank(website)) not valid,
  add constraint companies_phone_visible check (phone is null or not private.is_blank(phone)) not valid,
  add constraint companies_employee_range_known
    check (employee_range in ('1-5', '6-15', '16-30', '31+')) not valid;

-- Counties a company serves that aren't covered yet. Never a service area.
create table public.company_waitlist (
  company_id uuid not null references public.companies (id) on delete cascade,
  county_id uuid not null references public.counties (id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (company_id, county_id)
);
create index company_waitlist_county_idx on public.company_waitlist (county_id);

-- Who blocked or unblocked a company, when and why. Only added to.
create table public.company_status_events (
  id bigint generated always as identity primary key,
  -- A company with a history can't be deleted.
  company_id uuid not null references public.companies (id) on delete restrict,
  blocked boolean not null,
  reason text not null check (length(reason) <= 500 and not private.is_blank(reason)),
  actor_id uuid not null,
  actor_email text not null,
  at timestamptz not null default clock_timestamp()
);
create index company_status_events_company_idx on public.company_status_events (company_id, id);

-- --------------------------------------------------------------- Invariants

create function private.refuse_uncovered_county() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.counties c where c.id = new.county_id and c.is_live) then
    raise exception 'county_not_live' using errcode = 'check_violation';
  end if;
  return new;
end $$;

-- A county already held stays if it later stops being live.
create trigger company_counties_live_only before insert or update on public.company_counties
  for each row execute function private.refuse_uncovered_county();

-- Checked when the transaction ends, so a change can swap one choice for another.
create function private.require_company_choices() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  target uuid := case
    when tg_table_name = 'companies' then (to_jsonb(coalesce(new, old)) ->> 'id')::uuid
    else (to_jsonb(coalesce(old, new)) ->> 'company_id')::uuid
  end;
begin
  if not exists (select 1 from public.companies c where c.id = target and c.onboarded_at is not null) then
    return null;
  end if;
  if not exists (select 1 from public.company_counties x where x.company_id = target)
     and not exists (select 1 from public.company_waitlist x where x.company_id = target)
  then
    raise exception 'no_county' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.company_specialties x where x.company_id = target) then
    raise exception 'no_specialty' using errcode = 'check_violation';
  end if;
  return null;
end $$;

create constraint trigger companies_keep_choices after insert or update of onboarded_at on public.companies
  deferrable initially deferred for each row execute function private.require_company_choices();
create constraint trigger company_counties_keep_choices after update or delete on public.company_counties
  deferrable initially deferred for each row execute function private.require_company_choices();
create constraint trigger company_waitlist_keep_choices after update or delete on public.company_waitlist
  deferrable initially deferred for each row execute function private.require_company_choices();
create constraint trigger company_specialties_keep_choices after update or delete on public.company_specialties
  deferrable initially deferred for each row execute function private.require_company_choices();

revoke execute on function private.refuse_uncovered_county(), private.require_company_choices() from public;

-- ------------------------------------------------------------------- Access

alter table public.company_waitlist enable row level security;
alter table public.company_status_events enable row level security;

revoke all on public.company_waitlist, public.company_status_events from anon, authenticated;
grant select on public.company_waitlist, public.company_status_events to authenticated;

create policy "read own waitlist or as admin" on public.company_waitlist
  for select to authenticated
  using (company_id in (select private.my_company_ids()) or (select private.is_admin()));
create policy "admins read status history" on public.company_status_events
  for select to authenticated using ((select private.is_admin()));
create policy "live session only" on public.company_waitlist as restrictive for all to authenticated
  using ((select private.session_is_live())) with check ((select private.session_is_live()));
create policy "live session only" on public.company_status_events as restrictive for all to authenticated
  using ((select private.session_is_live())) with check ((select private.session_is_live()));

-- Every change to a company now goes through the functions below.
drop policy "update own company" on public.companies;
revoke update (name, website, phone, employee_range) on public.companies from authenticated;

-- The server key can't set or clear a block, finish onboarding, or touch the history.
-- It keeps the columns payment processing will need.
revoke insert, update on public.companies from service_role;
grant insert (id, name, website, phone, employee_range, stripe_customer_id, created_at),
      update (name, website, phone, employee_range, stripe_customer_id)
  on public.companies to service_role;
revoke insert, update, delete, truncate on public.company_status_events from service_role;

-- ---------------------------------------------------------------- Functions

create function private.save_company_settings(
  p_version timestamptz, p_name text, p_website text, p_phone text, p_employee_range text,
  p_counties uuid[], p_waitlist uuid[], p_specialties text[]
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
  current_row public.companies;
  areas uuid[] := coalesce(p_counties, '{}');
  waiting uuid[] := coalesce(p_waitlist, '{}');
  skills text[] := coalesce(p_specialties, '{}');
begin
  -- The company comes from who is signed in, never from the caller.
  select m.company_id into target from public.company_memberships m where m.user_id = auth.uid();
  if target is null or not private.session_is_live() then
    raise exception 'Not a company user' using errcode = 'insufficient_privilege';
  end if;

  select * into current_row from public.companies c where c.id = target for update;
  if current_row.updated_at is distinct from p_version then
    return 'stale';
  end if;

  if cardinality(areas) = 0 and cardinality(waiting) = 0 then
    raise exception 'no_county' using errcode = 'check_violation';
  end if;
  if cardinality(skills) = 0 then
    raise exception 'no_specialty' using errcode = 'check_violation';
  end if;
  -- Only a county that isn't covered yet can be waited for.
  if exists (
    select 1 from unnest(waiting) w(id)
     where not exists (select 1 from public.counties c where c.id = w.id and not c.is_live)
  ) then
    raise exception 'county_live' using errcode = 'check_violation';
  end if;

  delete from public.company_counties x where x.company_id = target and x.county_id <> all (areas);
  -- Only what is new is inserted, so a county already held is not checked again.
  insert into public.company_counties (company_id, county_id)
  select distinct target, a.id from unnest(areas) a(id)
   where not exists (
     select 1 from public.company_counties x where x.company_id = target and x.county_id = a.id);

  delete from public.company_waitlist x where x.company_id = target;
  insert into public.company_waitlist (company_id, county_id)
  select distinct target, w.id from unnest(waiting) w(id);

  delete from public.company_specialties x where x.company_id = target and x.specialty <> all (skills);
  insert into public.company_specialties (company_id, specialty)
  select distinct target, s.name from unnest(skills) s(name)
  on conflict do nothing;

  update public.companies set
    name = btrim(coalesce(p_name, '')),
    website = nullif(btrim(coalesce(p_website, '')), ''),
    phone = nullif(btrim(coalesce(p_phone, '')), ''),
    employee_range = nullif(p_employee_range, ''),
    onboarded_at = coalesce(onboarded_at, now())
  where id = target;
  return 'saved';
end $$;

create function private.set_company_block(p_company_id uuid, p_blocked boolean, p_reason text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  why text := btrim(coalesce(p_reason, ''));
  current_row public.companies;
begin
  if not private.is_admin() or not private.session_is_live() then
    raise exception 'Only admins can block a company' using errcode = 'insufficient_privilege';
  end if;
  if p_blocked is null or private.is_blank(why) or length(why) > 500 then
    raise exception 'Give a reason of up to 500 characters' using errcode = 'check_violation';
  end if;

  select * into current_row from public.companies c where c.id = p_company_id for update;
  -- Someone else got there first, or the company is gone.
  if not found or (current_row.blocked_at is not null) = p_blocked then
    return 'stale';
  end if;

  update public.companies set blocked_at = case when p_blocked then now() end where id = p_company_id;
  insert into public.company_status_events (company_id, blocked, reason, actor_id, actor_email)
  select p_company_id, p_blocked, why, u.id, u.email from public.users u where u.id = auth.uid();
  return 'saved';
end $$;

revoke execute on function
  private.save_company_settings(timestamptz, text, text, text, text, uuid[], uuid[], text[]),
  private.set_company_block(uuid, boolean, text)
from public;
grant execute on function
  private.save_company_settings(timestamptz, text, text, text, text, uuid[], uuid[], text[]),
  private.set_company_block(uuid, boolean, text)
to authenticated;

create function public.save_company_settings(
  p_version timestamptz, p_name text, p_website text, p_phone text, p_employee_range text,
  p_counties uuid[], p_waitlist uuid[], p_specialties text[]
) returns text
language sql security invoker set search_path = '' as $$
  select private.save_company_settings(
    p_version, p_name, p_website, p_phone, p_employee_range, p_counties, p_waitlist, p_specialties);
$$;

create function public.set_company_block(p_company_id uuid, p_blocked boolean, p_reason text)
returns text
language sql security invoker set search_path = '' as $$
  select private.set_company_block(p_company_id, p_blocked, p_reason);
$$;

/* What a company's status is today, worked out from the facts. Payment adds to this in M17. */
create function public.account_status(company public.companies) returns text
language sql stable security invoker set search_path = '' as $$
  select case
    when company.blocked_at is not null then 'blocked'
    when company.onboarded_at is null then 'setup_incomplete'
    when not exists (
      select 1 from public.company_counties x join public.counties c on c.id = x.county_id
       where x.company_id = company.id and c.is_live) then 'waitlist'
    else 'no_subscription'
  end;
$$;

-- For searching the admin list by company name or the owner's email.
create function public.company_search(company public.companies) returns text
language sql stable security invoker set search_path = '' as $$
  select lower(company.name || ' ' || coalesce((
    select string_agg(u.email, ' ') from public.company_memberships m
      join public.users u on u.id = m.user_id
     where m.company_id = company.id), ''));
$$;

revoke execute on function
  public.save_company_settings(timestamptz, text, text, text, text, uuid[], uuid[], text[]),
  public.set_company_block(uuid, boolean, text),
  public.account_status(public.companies),
  public.company_search(public.companies)
from public, anon;
grant execute on function
  public.save_company_settings(timestamptz, text, text, text, text, uuid[], uuid[], text[]),
  public.set_company_block(uuid, boolean, text),
  public.account_status(public.companies),
  public.company_search(public.companies)
to authenticated;
