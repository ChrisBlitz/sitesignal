-- Guards that hold for every table and function, including ones added later.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(9);

select is_empty(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
       and not c.relrowsecurity $$,
  'every public table has row-level security on'
);

select is_empty(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
       and (has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate')
         or has_any_column_privilege('anon', c.oid, 'select, insert, update')) $$,
  'signed-out visitors have no access to any table or view'
);

select is_empty(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
       and has_table_privilege('authenticated', c.oid, 'insert, update, delete, truncate') $$,
  'signed-in users have no table-wide write access'
);

-- The complete list of columns a signed-in user may write. Extending it is a deliberate act.
select set_eq(
  $$ select table_name || '.' || column_name || ':' || privilege_type
     from information_schema.column_privileges
     where table_schema = 'public' and grantee = 'authenticated'
       and privilege_type in ('INSERT', 'UPDATE') $$,
  array[
    'users.name:UPDATE', 'users.report_emails:UPDATE',
    'companies.name:UPDATE', 'companies.website:UPDATE',
    'companies.phone:UPDATE', 'companies.employee_range:UPDATE',
    'permits.permit_number:INSERT', 'permits.issuing_authority:INSERT', 'permits.address:INSERT',
    'permits.city:INSERT', 'permits.county_id:INSERT', 'permits.project_type:INSERT',
    'permits.issue_date:INSERT', 'permits.applicant:INSERT', 'permits.description:INSERT',
    'permits.source_url:INSERT',
    'permits.permit_number:UPDATE',
    'permits.issuing_authority:UPDATE',
    'permits.address:UPDATE',
    'permits.city:UPDATE',
    'permits.county_id:UPDATE',
    'permits.project_type:UPDATE',
    'permits.issue_date:UPDATE',
    'permits.applicant:UPDATE',
    'permits.description:UPDATE',
    'permits.source_url:UPDATE'
  ],
  'signed-in users can write exactly these columns'
);

select is_empty(
  $$ select p.proname::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosecdef
       and (has_function_privilege('anon', p.oid, 'execute')
         or has_function_privilege('authenticated', p.oid, 'execute')) $$,
  'no privileged function in the public schema can be called from a browser'
);

select is_empty(
  $$ select p.proname::text from pg_proc p
     where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prosecdef
       and not coalesce(p.proconfig::text, '') like '%search_path=%' $$,
  'every privileged function pins its search path'
);

select is_empty(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
       and not exists (
         select 1 from pg_policies p
         where p.schemaname = 'public' and p.tablename = c.relname
           and p.policyname = 'live session only' and p.permissive = 'RESTRICTIVE'
           and p.cmd = 'ALL' and p.roles = '{authenticated}'
       ) $$,
  'every public table refuses tokens whose session has ended'
);

select trigger_is(
  'auth', 'users', 'before_auth_user_update', 'private', 'discard_unproven_signup',
  'a password set before confirmation is discarded'
);

-- A table created from now on starts closed.
create table public.probe (id int);
select ok(
  not has_table_privilege('anon', 'public.probe', 'select')
  and not has_table_privilege('authenticated', 'public.probe', 'select, insert, update, delete'),
  'new tables are not exposed by default'
);

select * from finish();
rollback;
