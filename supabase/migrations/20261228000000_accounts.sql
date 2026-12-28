-- M3: accounts, companies, memberships, admins and service areas.
-- Every table is locked by default. Clients get read access to their own rows
-- only; M4 adds admin and write policies.

-- New tables are not readable or writable by browser roles unless granted.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '',
  email text not null,
  report_emails boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 200),
  website text,
  phone text,
  employee_range text,
  -- 'paused' until a subscription exists, so a new signup receives no leads.
  status text not null default 'paused' check (status in ('active', 'paused', 'waitlist')),
  stripe_customer_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.company_memberships (
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (company_id, user_id),
  -- One company per user.
  constraint company_memberships_user_key unique (user_id),
  -- MVP only: one user per company. Drop this constraint to allow teams.
  constraint company_memberships_one_user_key unique (company_id)
);

create table public.platform_admins (
  user_id uuid primary key references public.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.counties (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  state text not null check (length(state) = 2),
  is_live boolean not null default false,
  unique (name, state)
);

create table public.company_counties (
  company_id uuid not null references public.companies (id) on delete cascade,
  county_id uuid not null references public.counties (id) on delete restrict,
  primary key (company_id, county_id)
);
create index company_counties_county_idx on public.company_counties (county_id);

create table public.company_specialties (
  company_id uuid not null references public.companies (id) on delete cascade,
  specialty text not null check (specialty in ('office', 'medical')),
  primary key (company_id, specialty)
);

create trigger users_updated_at before update on public.users
  for each row execute function public.set_updated_at();
create trigger companies_updated_at before update on public.companies
  for each row execute function public.set_updated_at();

-- Reference data, needed in every environment.
insert into public.counties (name, state, is_live) values
  ('Loudoun', 'VA', true),
  ('Fairfax', 'VA', false);

-- An account is an admin or a company user, never both.
create function public.keep_admins_and_members_apart() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Serialize both kinds of insert for one user so they cannot race.
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  if tg_table_name = 'platform_admins' then
    if exists (select 1 from public.company_memberships m where m.user_id = new.user_id) then
      raise exception 'A company user cannot be an admin' using errcode = 'check_violation';
    end if;
  elsif exists (select 1 from public.platform_admins a where a.user_id = new.user_id) then
    raise exception 'An admin cannot join a company' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger platform_admins_exclusive before insert or update on public.platform_admins
  for each row execute function public.keep_admins_and_members_apart();
create trigger company_memberships_exclusive before insert or update on public.company_memberships
  for each row execute function public.keep_admins_and_members_apart();

-- The profile and company are created once the email address is confirmed.
-- Sign-up metadata is editable by the user, so it only ever supplies names.
create function public.handle_auth_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  company_name text := left(btrim(coalesce(new.raw_user_meta_data ->> 'company_name', '')), 200);
  new_company_id uuid;
begin
  if new.email_confirmed_at is null then
    return new;
  end if;

  if exists (select 1 from public.users u where u.id = new.id) then
    update public.users set email = new.email where id = new.id and email is distinct from new.email;
    return new;
  end if;

  insert into public.users (id, email, name)
  values (new.id, new.email, left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 200));

  if company_name <> '' then
    insert into public.companies (name) values (company_name) returning id into new_company_id;
    insert into public.company_memberships (company_id, user_id) values (new_company_id, new.id);
  end if;
  return new;
end $$;

create trigger on_auth_user_change
  after insert or update of email, email_confirmed_at on auth.users
  for each row execute function public.handle_auth_user();

revoke execute on function public.set_updated_at() from public, anon, authenticated;
revoke execute on function public.keep_admins_and_members_apart() from public, anon, authenticated;
revoke execute on function public.handle_auth_user() from public, anon, authenticated;

-- Row-level security: read your own rows, write nothing.
alter table public.users enable row level security;
alter table public.companies enable row level security;
alter table public.company_memberships enable row level security;
alter table public.platform_admins enable row level security;
alter table public.counties enable row level security;
alter table public.company_counties enable row level security;
alter table public.company_specialties enable row level security;

revoke all on all tables in schema public from anon, authenticated;
grant all on all tables in schema public to service_role;
grant select on
  public.users, public.companies, public.company_memberships, public.platform_admins,
  public.counties, public.company_counties, public.company_specialties
to authenticated;

create policy "read own profile" on public.users
  for select to authenticated using (id = (select auth.uid()));
create policy "read own membership" on public.company_memberships
  for select to authenticated using (user_id = (select auth.uid()));
create policy "read own admin row" on public.platform_admins
  for select to authenticated using (user_id = (select auth.uid()));
create policy "read own company" on public.companies
  for select to authenticated using (
    id in (select m.company_id from public.company_memberships m where m.user_id = (select auth.uid()))
  );
create policy "read own service areas" on public.company_counties
  for select to authenticated using (
    company_id in (select m.company_id from public.company_memberships m where m.user_id = (select auth.uid()))
  );
create policy "read own specialties" on public.company_specialties
  for select to authenticated using (
    company_id in (select m.company_id from public.company_memberships m where m.user_id = (select auth.uid()))
  );
create policy "signed-in users read counties" on public.counties
  for select to authenticated using (true);
