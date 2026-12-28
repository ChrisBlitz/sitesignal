-- M4: admin read access, the few writes customers are allowed, and safe defaults.
--
-- The rules every later migration follows:
--   1. Enable row-level security on each new table.
--   2. Grant only the operations, and for updates only the columns, that are needed.
--   3. Key customer policies on company membership, never on a value from the browser.
--   4. Put helper functions in `private`, which the API does not expose.
--   5. Add the table to the tests in supabase/tests and tests/integration.

-- New functions are not callable by browser roles unless granted.
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;

create schema private;
grant usage on schema private to authenticated;

-- Security definer so that policies can consult these tables without recursing.
create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins a where a.user_id = auth.uid());
$$;

create function private.my_company_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.company_id from public.company_memberships m where m.user_id = auth.uid();
$$;

revoke execute on function private.is_admin(), private.my_company_ids() from public;
grant execute on function private.is_admin(), private.my_company_ids() to authenticated;

-- Reading: your own rows, or everything for admins.
drop policy "read own profile" on public.users;
drop policy "read own company" on public.companies;
drop policy "read own membership" on public.company_memberships;
drop policy "read own service areas" on public.company_counties;
drop policy "read own specialties" on public.company_specialties;

create policy "read own profile or as admin" on public.users
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));
create policy "read own company or as admin" on public.companies
  for select to authenticated
  using (id in (select private.my_company_ids()) or (select private.is_admin()));
create policy "read own membership or as admin" on public.company_memberships
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "read own service areas or as admin" on public.company_counties
  for select to authenticated
  using (company_id in (select private.my_company_ids()) or (select private.is_admin()));
create policy "read own specialties or as admin" on public.company_specialties
  for select to authenticated
  using (company_id in (select private.my_company_ids()) or (select private.is_admin()));

-- Writing. Column grants keep status, Stripe ids, email and ids out of reach.
-- Service areas and specialties stay read-only until M10, which changes them
-- through one function so a company can never be left with none.
alter table public.users
  add constraint users_name_length check (length(name) <= 200);
alter table public.companies
  add constraint companies_website_length check (length(website) <= 200),
  add constraint companies_phone_length check (length(phone) <= 40),
  add constraint companies_employee_range_length check (length(employee_range) <= 20);

grant update (name, report_emails) on public.users to authenticated;
grant update (name, website, phone, employee_range) on public.companies to authenticated;

create policy "update own profile" on public.users
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
create policy "update own company" on public.companies
  for update to authenticated
  using (id in (select private.my_company_ids()))
  with check (id in (select private.my_company_ids()));
