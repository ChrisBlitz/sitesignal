-- Pre-M8: a fixed list of issuing authorities, recorded imports, removal and
-- correction with reasons, history nobody can rewrite, and an earliest date.

-- A signed-out or ended session is never an admin or a member, including inside
-- functions that run past row-level security.
create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.session_is_live()
     and exists (select 1 from public.platform_admins a where a.user_id = auth.uid());
$$;

create or replace function private.my_company_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.company_id from public.company_memberships m
  where m.user_id = auth.uid() and private.session_is_live();
$$;

-- ---------------------------------------------------------------- Authorities
-- Who may issue a building permit. Town offices issue zoning permits, not
-- building permits, so they are not listed. Add a row to support a new county.

create table public.permit_authorities (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  county_id uuid not null references public.counties (id) on delete restrict,
  active boolean not null default true,
  source_url text not null,
  created_at timestamptz not null default now()
);

create table public.permit_authority_aliases (
  -- Lower case with single spaces. The canonical name is listed too.
  alias text primary key check (alias = lower(regexp_replace(btrim(alias), '\s+', ' ', 'g'))),
  authority_id uuid not null references public.permit_authorities (id) on delete cascade
);
create index permit_authority_aliases_authority_idx on public.permit_authority_aliases (authority_id);

insert into public.permit_authorities (name, county_id, source_url)
select 'Loudoun County Department of Building and Development', c.id, 'https://www.loudoun.gov/4264/Permitting'
from public.counties c where c.name = 'Loudoun' and c.state = 'VA';

insert into public.permit_authority_aliases (alias, authority_id)
select v.alias, a.id
from public.permit_authorities a
cross join (values
  ('loudoun county department of building and development'),
  ('loudoun county'),
  ('loudoun county, va'),
  ('loudoun county building and development')
) as v(alias)
where a.name = 'Loudoun County Department of Building and Development';

alter table public.permit_authorities enable row level security;
alter table public.permit_authority_aliases enable row level security;
revoke all on public.permit_authorities, public.permit_authority_aliases from anon, authenticated;
grant select on public.permit_authorities, public.permit_authority_aliases to authenticated;
create policy "admins read authorities" on public.permit_authorities
  for select to authenticated using ((select private.is_admin()));
create policy "admins read authority spellings" on public.permit_authority_aliases
  for select to authenticated using ((select private.is_admin()));

-- -------------------------------------------------------------------- Imports

create table public.permit_imports (
  id uuid primary key default gen_random_uuid(),
  -- No foreign key: the record must outlive the account and never change.
  imported_by uuid,
  importer_email text not null default '',
  imported_at timestamptz not null default now(),
  file_name text not null default '' check (length(file_name) <= 200),
  imported_count int not null check (imported_count >= 0),
  duplicate_count int not null check (duplicate_count >= 0),
  failed_count int not null check (failed_count >= 0),
  -- Rows the file check rejected before anything was sent to the database.
  invalid_count int not null check (invalid_count >= 0)
);
create index permit_imports_at_idx on public.permit_imports (imported_at desc, id);

alter table public.permit_imports enable row level security;
revoke all on public.permit_imports from anon, authenticated;
grant select on public.permit_imports to authenticated;
create policy "admins read imports" on public.permit_imports
  for select to authenticated using ((select private.is_admin()));

-- ------------------------------------------------------------ Permit columns

alter table public.permits
  add column issuing_authority_id uuid references public.permit_authorities (id) on delete restrict,
  add column import_id uuid references public.permit_imports (id) on delete restrict
    deferrable initially deferred,
  add column removed_at timestamptz;

update public.permits p set issuing_authority_id = a.authority_id
from public.permit_authority_aliases a
where a.alias = lower(regexp_replace(btrim(p.issuing_authority), '\s+', ' ', 'g'));

do $$
declare
  unmatched text;
begin
  select string_agg(distinct p.issuing_authority, '; ') into unmatched
  from public.permits p where p.issuing_authority_id is null;
  if unmatched is not null then
    raise exception 'Permits name authorities that are not on the list: %', unmatched;
  end if;
end $$;

drop index public.permits_authority_number_key;
alter table public.permits
  alter column issuing_authority_id set not null,
  drop column issuing_authority,
  add constraint permits_issue_date_floor check (issue_date >= date '2000-01-01'),
  -- Only a permit that was never researched can be removed.
  add constraint permits_removed_only_when_new check (removed_at is null or research_status = 'new');

-- One permit per authority and number, ignoring case and extra spaces. A removed
-- import does not block importing a corrected file.
create unique index permits_authority_number_key
  on public.permits (issuing_authority_id, lower(regexp_replace(btrim(permit_number), '\s+', ' ', 'g')))
  where removed_at is null;
create index permits_import_idx on public.permits (import_id);

grant insert (issuing_authority_id) on public.permits to authenticated;
grant update (issuing_authority_id) on public.permits to authenticated;

alter policy "admins correct new permits" on public.permits
  using ((select private.is_admin()) and research_status = 'new' and removed_at is null)
  with check ((select private.is_admin()) and research_status = 'new' and removed_at is null);

-- Security definer so the check sees the list whoever is writing.
create function public.check_permit_authority() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  county uuid;
  is_active boolean;
begin
  select a.county_id, a.active into county, is_active
  from public.permit_authorities a where a.id = new.issuing_authority_id;
  if county is distinct from new.county_id then
    raise exception 'That authority does not issue permits in this county' using errcode = 'check_violation';
  end if;
  if not is_active and (tg_op = 'INSERT' or new.issuing_authority_id is distinct from old.issuing_authority_id) then
    raise exception 'That authority is not active' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke execute on function public.check_permit_authority() from public, anon, authenticated;

create trigger permits_check_authority before insert or update of issuing_authority_id, county_id
  on public.permits for each row execute function public.check_permit_authority();

-- -------------------------------------------------------------------- History

alter table public.permit_edits
  drop constraint permit_edits_permit_id_fkey,
  drop constraint permit_edits_edited_by_fkey,
  add constraint permit_edits_permit_id_fkey
    foreign key (permit_id) references public.permits (id) on delete restrict,
  add column kind text not null default 'edit' check (kind in ('edit', 'correction', 'removal')),
  add column reason text not null default '' check (length(reason) <= 500);

-- Every change to a permit's facts is written here by the database, whoever makes it.
create or replace function public.record_permit_edit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  fields constant text[] := array[
    'permit_number', 'issuing_authority', 'address', 'city', 'county', 'project_type',
    'issue_date', 'applicant', 'description', 'source_url', 'import_id', 'removed_at'
  ];
  before jsonb := to_jsonb(old) || jsonb_build_object(
    'county', (select c.name from public.counties c where c.id = old.county_id),
    'issuing_authority',
      (select a.name from public.permit_authorities a where a.id = old.issuing_authority_id));
  after jsonb := to_jsonb(new) || jsonb_build_object(
    'county', (select c.name from public.counties c where c.id = new.county_id),
    'issuing_authority',
      (select a.name from public.permit_authorities a where a.id = new.issuing_authority_id));
  changed jsonb;
begin
  select jsonb_object_agg(f, jsonb_build_object('from', before -> f, 'to', after -> f))
    into changed
    from unnest(fields) as f
   where before -> f is distinct from after -> f;

  if changed is not null then
    insert into public.permit_edits (permit_id, edited_by, editor_email, changes, kind, reason)
    values (
      new.id,
      auth.uid(),
      coalesce((select u.email from public.users u where u.id = auth.uid()), ''),
      changed,
      coalesce(nullif(current_setting('app.change_kind', true), ''), 'edit'),
      coalesce(current_setting('app.change_reason', true), '')
    );
  end if;
  return null;
end $$;

-- Append-only. The service key loses the privileges; the triggers also stop
-- anything else short of the database owner switching them off.
revoke insert, update, delete, truncate on public.permit_edits from service_role;
revoke insert, update, delete, truncate on public.permit_imports from service_role;
revoke delete, truncate on public.permits from service_role;

create function public.refuse_history_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Records in % are permanent', tg_table_name using errcode = 'insufficient_privilege';
end $$;
revoke execute on function public.refuse_history_change() from public, anon, authenticated;

create trigger permit_edits_permanent before update or delete on public.permit_edits
  for each row execute function public.refuse_history_change();
create trigger permit_edits_no_truncate before truncate on public.permit_edits
  for each statement execute function public.refuse_history_change();
create trigger permit_imports_permanent before update or delete on public.permit_imports
  for each row execute function public.refuse_history_change();
create trigger permit_imports_no_truncate before truncate on public.permit_imports
  for each statement execute function public.refuse_history_change();
create trigger permits_permanent before delete on public.permits
  for each row execute function public.refuse_history_change();
create trigger permits_no_truncate before truncate on public.permits
  for each statement execute function public.refuse_history_change();

-- Restrictive session policy for the new tables, as for all others.
do $$
declare
  target text;
begin
  foreach target in array array['permit_authorities', 'permit_authority_aliases', 'permit_imports'] loop
    execute format(
      'create policy "live session only" on public.%I as restrictive for all to authenticated '
      'using ((select private.session_is_live())) with check ((select private.session_is_live()))',
      target
    );
  end loop;
end $$;

-- ----------------------------------------------------------------- Importing
/*
 * Preview (p_commit false) and import (p_commit true) share one duplicate rule.
 * It runs as the owner so that only this path can attach a permit to an import
 * record, so it checks for an admin itself. A committed call is recorded.
 */
drop function public.import_permits(jsonb, boolean);

create function private.import_permits(p_rows jsonb, p_commit boolean, p_file_name text, p_invalid int)
returns table (row_number int, outcome text)
language plpgsql security definer set search_path = '' as $$
declare
  item jsonb;
  batch uuid := gen_random_uuid();
  imported int := 0;
  duplicates int := 0;
  failures int := 0;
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
       where p.removed_at is null
         and p.issuing_authority_id = (item ->> 'issuing_authority_id')::uuid
         and lower(regexp_replace(btrim(p.permit_number), '\s+', ' ', 'g'))
             = lower(regexp_replace(btrim(item ->> 'permit_number'), '\s+', ' ', 'g'))
    ) then
      outcome := 'duplicate';
    elsif not p_commit then
      outcome := 'ready';
    else
      begin
        insert into public.permits (
          permit_number, issuing_authority_id, address, city, county_id, project_type,
          issue_date, applicant, description, source_url, import_id
        ) values (
          item ->> 'permit_number', (item ->> 'issuing_authority_id')::uuid, item ->> 'address',
          item ->> 'city', (item ->> 'county_id')::uuid, item ->> 'project_type',
          (item ->> 'issue_date')::date, coalesce(item ->> 'applicant', ''),
          item ->> 'description', item ->> 'source_url', batch
        );
        outcome := 'imported';
      exception
        when unique_violation then outcome := 'duplicate';
        when others then outcome := 'failed';
      end;
    end if;
    imported := imported + (outcome = 'imported')::int;
    duplicates := duplicates + (outcome = 'duplicate')::int;
    failures := failures + (outcome = 'failed')::int;
    return next;
  end loop;

  if p_commit then
    insert into public.permit_imports (
      id, imported_by, importer_email, file_name,
      imported_count, duplicate_count, failed_count, invalid_count
    ) values (
      batch, auth.uid(),
      coalesce((select u.email from public.users u where u.id = auth.uid()), ''),
      left(coalesce(p_file_name, ''), 200), imported, duplicates, failures, greatest(coalesce(p_invalid, 0), 0)
    );
  end if;
end $$;

create function public.import_permits(
  p_rows jsonb, p_commit boolean, p_file_name text default '', p_invalid int default 0
) returns table (row_number int, outcome text)
language sql security invoker set search_path = '' as $$
  select * from private.import_permits(p_rows, p_commit, p_file_name, p_invalid);
$$;

-- ------------------------------------------------------------------- Removal
/* Removes still-New imported permits: one, or all from an import. They are kept. */
create function private.remove_imported_permits(p_import_id uuid, p_permit_id uuid, p_reason text)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  why text := btrim(coalesce(p_reason, ''));
  removed int;
begin
  if not private.is_admin() then
    raise exception 'Only admins can remove permits' using errcode = 'insufficient_privilege';
  end if;
  if length(why) not between 1 and 500 then
    raise exception 'Give a reason of up to 500 characters' using errcode = 'check_violation';
  end if;
  if p_import_id is null and p_permit_id is null then
    raise exception 'Say which permits to remove' using errcode = 'check_violation';
  end if;

  perform set_config('app.change_kind', 'removal', true);
  perform set_config('app.change_reason', why, true);
  update public.permits p set removed_at = now()
   where p.import_id is not null and p.removed_at is null and p.research_status = 'new'
     and (p_import_id is null or p.import_id = p_import_id)
     and (p_permit_id is null or p.id = p_permit_id);
  get diagnostics removed = row_count;
  perform set_config('app.change_kind', '', true);
  perform set_config('app.change_reason', '', true);
  return removed;
end $$;

create function public.remove_imported_permits(
  p_reason text, p_import_id uuid default null, p_permit_id uuid default null
) returns int
language sql security invoker set search_path = '' as $$
  select private.remove_imported_permits(p_import_id, p_permit_id, p_reason);
$$;

-- ---------------------------------------------------------------- Correction
/*
 * For permits past New, which the ordinary edit refuses. Needs a reason. Returns
 * 'corrected', 'unchanged', or 'stale' when the permit moved on since p_version.
 */
create function private.correct_permit(p_id uuid, p_version timestamptz, p_reason text, p_values jsonb)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  why text := btrim(coalesce(p_reason, ''));
  current_row public.permits;
  next_row public.permits;
begin
  if not private.is_admin() then
    raise exception 'Only admins can correct permits' using errcode = 'insufficient_privilege';
  end if;
  if length(why) not between 1 and 500 then
    raise exception 'Give a reason of up to 500 characters' using errcode = 'check_violation';
  end if;

  select * into current_row from public.permits p
   where p.id = p_id and p.updated_at = p_version
     and p.research_status <> 'new' and p.removed_at is null
   for update;
  if not found then
    return 'stale';
  end if;

  -- Only the permit's facts can be taken from the caller.
  next_row := jsonb_populate_record(current_row, (
    select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from jsonb_each(p_values)
     where key in ('permit_number', 'issuing_authority_id', 'address', 'city', 'county_id',
                   'project_type', 'issue_date', 'applicant', 'description', 'source_url')
  ));
  if to_jsonb(next_row) = to_jsonb(current_row) then
    return 'unchanged';
  end if;

  perform set_config('app.change_kind', 'correction', true);
  perform set_config('app.change_reason', why, true);
  update public.permits set
    permit_number = next_row.permit_number,
    issuing_authority_id = next_row.issuing_authority_id,
    address = next_row.address,
    city = next_row.city,
    county_id = next_row.county_id,
    project_type = next_row.project_type,
    issue_date = next_row.issue_date,
    applicant = next_row.applicant,
    description = next_row.description,
    source_url = next_row.source_url
   where id = p_id;
  perform set_config('app.change_kind', '', true);
  perform set_config('app.change_reason', '', true);
  return 'corrected';
end $$;

create function public.correct_permit(p_id uuid, p_version timestamptz, p_reason text, p_values jsonb)
returns text
language sql security invoker set search_path = '' as $$
  select private.correct_permit(p_id, p_version, p_reason, p_values);
$$;

revoke execute on function
  private.import_permits(jsonb, boolean, text, int),
  private.remove_imported_permits(uuid, uuid, text),
  private.correct_permit(uuid, timestamptz, text, jsonb),
  public.import_permits(jsonb, boolean, text, int),
  public.remove_imported_permits(text, uuid, uuid),
  public.correct_permit(uuid, timestamptz, text, jsonb)
from public, anon;
grant execute on function
  private.import_permits(jsonb, boolean, text, int),
  private.remove_imported_permits(uuid, uuid, text),
  private.correct_permit(uuid, timestamptz, text, jsonb),
  public.import_permits(jsonb, boolean, text, int),
  public.remove_imported_permits(text, uuid, uuid),
  public.correct_permit(uuid, timestamptz, text, jsonb)
to authenticated;
