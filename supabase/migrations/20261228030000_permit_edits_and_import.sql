-- M7: editing New permits with an audit trail, and CSV import.

-- Holds for every way a permit can be written.
create function public.refuse_future_issue_date() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.issue_date > (now() at time zone 'America/New_York')::date then
    raise exception 'The issue date cannot be in the future' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger permits_issue_date_not_future before insert or update of issue_date on public.permits
  for each row execute function public.refuse_future_issue_date();

create table public.permit_edits (
  id bigint generated always as identity primary key,
  permit_id uuid not null references public.permits (id) on delete cascade,
  edited_by uuid references public.users (id) on delete set null,
  -- Kept as text so the history still names the person if the account goes.
  editor_email text not null default '',
  edited_at timestamptz not null default now(),
  -- { "field": { "from": ..., "to": ... } }
  changes jsonb not null check (jsonb_typeof(changes) = 'object')
);
create index permit_edits_permit_idx on public.permit_edits (permit_id, edited_at desc, id desc);

alter table public.permit_edits enable row level security;
-- Read only from a session. Rows are written by the trigger below.
grant select on public.permit_edits to authenticated;
create policy "admins read permit history" on public.permit_edits
  for select to authenticated using ((select private.is_admin()));

create function public.record_permit_edit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  fields constant text[] := array[
    'permit_number', 'issuing_authority', 'address', 'city', 'county', 'project_type',
    'issue_date', 'applicant', 'description', 'source_url'
  ];
  before jsonb := to_jsonb(old) || jsonb_build_object(
    'county', (select c.name from public.counties c where c.id = old.county_id));
  after jsonb := to_jsonb(new) || jsonb_build_object(
    'county', (select c.name from public.counties c where c.id = new.county_id));
  changed jsonb;
begin
  select jsonb_object_agg(f, jsonb_build_object('from', before -> f, 'to', after -> f))
    into changed
    from unnest(fields) as f
   where before -> f is distinct from after -> f;

  if changed is not null then
    insert into public.permit_edits (permit_id, edited_by, editor_email, changes)
    values (
      new.id,
      (select u.id from public.users u where u.id = auth.uid()),
      coalesce((select u.email from public.users u where u.id = auth.uid()), ''),
      changed
    );
  end if;
  return null;
end $$;

create trigger permits_record_edit after update on public.permits
  for each row execute function public.record_permit_edit();

revoke execute on function public.refuse_future_issue_date() from public, anon, authenticated;
revoke execute on function public.record_permit_edit() from public, anon, authenticated;

-- Admins may correct a permit only while it is New, and never its status, author or dates.
grant update (
  permit_number, issuing_authority, address, city, county_id, project_type,
  issue_date, applicant, description, source_url
) on public.permits to authenticated;

create policy "admins correct new permits" on public.permits
  for update to authenticated
  using ((select private.is_admin()) and research_status = 'new')
  with check ((select private.is_admin()) and research_status = 'new');

/*
 * Preview (p_commit false) and import (p_commit true) share one duplicate rule.
 * Runs as the caller, so grants and row-level security apply. The whole call is
 * one transaction; a row the database refuses is reported and the rest continue.
 */
create function public.import_permits(p_rows jsonb, p_commit boolean)
returns table (row_number int, outcome text)
language plpgsql security invoker set search_path = '' as $$
declare
  item jsonb;
begin
  if not private.is_admin() then
    raise exception 'Only admins can import permits' using errcode = 'insufficient_privilege';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'Import at most 500 rows' using errcode = 'check_violation';
  end if;

  for item in select value from jsonb_array_elements(p_rows) loop
    row_number := (item ->> 'row')::int;
    if exists (
      select 1 from public.permits p
       where lower(btrim(p.issuing_authority)) = lower(btrim(item ->> 'issuing_authority'))
         and lower(btrim(p.permit_number)) = lower(btrim(item ->> 'permit_number'))
    ) then
      outcome := 'duplicate';
    elsif not p_commit then
      outcome := 'ready';
    else
      begin
        insert into public.permits (
          permit_number, issuing_authority, address, city, county_id, project_type,
          issue_date, description, source_url
        ) values (
          item ->> 'permit_number', item ->> 'issuing_authority', item ->> 'address',
          item ->> 'city', (item ->> 'county_id')::uuid, item ->> 'project_type',
          (item ->> 'issue_date')::date, item ->> 'description', item ->> 'source_url'
        );
        outcome := 'imported';
      exception
        when unique_violation then outcome := 'duplicate';
        when others then outcome := 'failed';
      end;
    end if;
    return next;
  end loop;
end $$;

revoke execute on function public.import_permits(jsonb, boolean) from public, anon;
grant execute on function public.import_permits(jsonb, boolean) to authenticated;
