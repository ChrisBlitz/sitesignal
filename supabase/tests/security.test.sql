-- Guards that hold for every table and function, including ones added later.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(26);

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
    'permits.permit_number:INSERT', 'permits.issuing_authority_id:INSERT', 'permits.address:INSERT',
    'permits.city:INSERT', 'permits.county_id:INSERT', 'permits.project_type:INSERT',
    'permits.issue_date:INSERT', 'permits.applicant:INSERT', 'permits.description:INSERT',
    'permits.source_url:INSERT',
    'permits.permit_number:UPDATE',
    'permits.issuing_authority_id:UPDATE',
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

-- History is permanent even for the database owner, short of disabling triggers.
insert into public.permits (
  id, permit_number, issuing_authority_id, address, city, county_id, project_type,
  issue_date, description, source_url
)
select '00000000-0000-4000-8000-00000000beef', 'PGTAP-1', a.id, '1 Test Way', 'Testville', a.county_id,
       'change_of_use', '2026-01-05', 'Test', 'https://records.test.example/1'
from public.permit_authorities a limit 1;
update public.permits set city = 'Elsewhere' where id = '00000000-0000-4000-8000-00000000beef';

select throws_ok(
  $$ update public.permit_edits set reason = 'rewritten'
     where permit_id = '00000000-0000-4000-8000-00000000beef' $$,
  '42501', null, 'history cannot be rewritten'
);
select throws_ok(
  $$ delete from public.permit_edits where permit_id = '00000000-0000-4000-8000-00000000beef' $$,
  '42501', null, 'history cannot be erased'
);
select throws_ok(
  $$ delete from public.permits where id = '00000000-0000-4000-8000-00000000beef' $$,
  '42501', null, 'permits cannot be deleted'
);
select throws_ok(
  $$ truncate public.permit_edits $$, '42501', null, 'history cannot be emptied'
);

-- A table created from now on starts closed.
create table public.probe (id int);
select ok(
  not has_table_privilege('anon', 'public.probe', 'select')
  and not has_table_privilege('authenticated', 'public.probe', 'select, insert, update, delete'),
  'new tables are not exposed by default'
);

select is_empty(
  $$ select c.relname::text from pg_class c
     where c.oid in ('public.leads'::regclass, 'public.lead_permits'::regclass,
                     'public.lead_contacts'::regclass, 'public.early_watch'::regclass,
                     'public.lead_events'::regclass)
       and has_table_privilege('service_role', c.oid, 'insert, update, delete, truncate') $$,
  'the server key cannot write the lead tables'
);

select ok(
  not has_table_privilege('service_role', 'public.company_status_events', 'insert, update, delete, truncate'),
  'the server key cannot write the block history'
);

select ok(
  not has_column_privilege('service_role', 'public.companies', 'blocked_at', 'update')
    and not has_column_privilege('service_role', 'public.companies', 'blocked_at', 'insert')
    and not has_column_privilege('service_role', 'public.companies', 'onboarded_at', 'update')
    and not has_column_privilege('service_role', 'public.companies', 'onboarded_at', 'insert'),
  'the server key cannot block a company or finish its onboarding'
);

select ok(
  not has_table_privilege('service_role', 'public.lead_assignments', 'insert, update, delete, truncate')
    and not has_table_privilege('service_role', 'public.assignment_events', 'insert, update, delete, truncate'),
  'the server key cannot write assignments, delivered copies or their history'
);

select ok(
  not has_table_privilege('service_role', 'public.lead_status_events', 'insert, update, delete, truncate')
    and not has_table_privilege('service_role', 'public.lead_notes', 'insert, update, delete, truncate')
    and not has_table_privilege('service_role', 'public.lead_disputes', 'insert, update, delete, truncate'),
  'the server key cannot write statuses, notes or disputes'
);

select ok(
  not has_table_privilege('service_role', 'public.reports', 'insert, update, delete, truncate'),
  'the server key cannot write reports'
);

select ok(
  not has_table_privilege('service_role', 'public.report_sends', 'insert, update, delete, truncate')
    and not has_table_privilege('service_role', 'public.report_send_items', 'insert, update, delete, truncate')
    and not has_table_privilege('service_role', 'public.email_events', 'insert, update, delete, truncate'),
  'the server key cannot write sends or their events directly'
);

select set_eq(
  $$ select p.proname::text from pg_proc p
     where p.pronamespace = 'private'::regnamespace and has_function_privilege('anon', p.oid, 'execute') $$,
  array['receive_email_event', 'record_billing',
        -- The scheduled report job has no signed-in user. Each checks a signature
        -- made with the sending secret before doing anything.
        'job_start', 'job_draft', 'job_begin', 'job_claim', 'job_accepted', 'job_failed',
        'job_note'],
  'a visitor can run only private functions that check a signature first'
);

select ok(
  not has_table_privilege('anon', 'private.email_webhook', 'select, insert, update, delete')
    and not has_table_privilege('authenticated', 'private.email_webhook', 'select, insert, update, delete')
    and not has_table_privilege('service_role', 'private.email_webhook', 'select, insert, update, delete')
    and not has_function_privilege('anon', 'public.set_email_webhook_secret(text)', 'execute')
    and not has_function_privilege('authenticated', 'public.set_email_webhook_secret(text)', 'execute'),
  'no one can read the webhook secret, and only the server key can set it'
);

select ok(
  not has_table_privilege('authenticated', 'private.sending_secret', 'select, insert, update, delete')
    and not has_table_privilege('service_role', 'private.sending_secret', 'select, insert, update, delete')
    and not has_function_privilege('authenticated', 'public.set_sending_secret(text)', 'execute')
    and not has_function_privilege('authenticated', 'private.proves(text, text)', 'execute'),
  'signed-in users cannot read, set or test the sending secret'
);

select ok(
  not has_table_privilege('authenticated', 'private.billing_secret', 'select, insert, update, delete')
    and not has_table_privilege('service_role', 'private.billing_secret', 'select, insert, update, delete')
    and not has_function_privilege('authenticated', 'public.set_billing_secret(text)', 'execute')
    and not has_table_privilege('authenticated', 'public.billing_periods', 'insert, update, delete')
    and not has_table_privilege('authenticated', 'public.billing_flags', 'insert, update, delete'),
  'signed-in users cannot write billing records or reach the billing secret'
);

select ok(
  not has_table_privilege('authenticated', 'public.guarantee_refunds', 'insert, update, delete')
    and not has_table_privilege('authenticated', 'public.guarantee_refund_events', 'insert, update, delete')
    and not has_function_privilege('anon', 'public.approve_refund(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.settle_refund(uuid, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.my_refunds()', 'execute'),
  'refunds are written only through the admin functions'
);

select is_empty(
  $$ select f::text from unnest(array[
       'private.refunds_due()', 'private.approve_refund(uuid)', 'private.retry_refund(uuid)',
       'private.settle_refund(uuid, text, text)', 'private.refund_log()',
       'private.billing_overview()']::regprocedure[]) f
     where pg_get_functiondef(f) not like '%private.require_admin()%' $$,
  'every refund function for admins checks for an admin'
);

select * from finish();
rollback;
