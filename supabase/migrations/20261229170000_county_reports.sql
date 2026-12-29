-- M19: importing the county's monthly permit spreadsheet by upload.
-- Every county row behind a permit is kept as it arrived. A row that no longer
-- matches what was last seen is flagged for an admin; the permit is not changed.

alter table public.permits drop constraint permits_project_type_check;
alter table public.permits add constraint permits_project_type_check check (
  project_type in (
    'tenant_improvement', 'new_construction', 'interior_alteration', 'change_of_use', 'occupancy_only'
  )
);

alter table public.permit_imports
  add column format text not null default 'csv' check (format in ('csv', 'county')),
  add column file_sha256 text check (file_sha256 ~ '^[0-9a-f]{64}$'),
  add column source_url text not null default '' check (length(source_url) <= 2000),
  add column changed_count int not null default 0 check (changed_count >= 0),
  add column removed_skipped_count int not null default 0 check (removed_skipped_count >= 0),
  add column left_out_count int not null default 0 check (left_out_count >= 0);
create index permit_imports_sha_idx on public.permit_imports (file_sha256) where file_sha256 is not null;

create table public.county_permit_records (
  id uuid primary key default gen_random_uuid(),
  -- Order of arrival: the newest row is what the next upload is compared with.
  seq bigint generated always as identity unique,
  permit_id uuid not null references public.permits (id) on delete restrict,
  import_id uuid not null references public.permit_imports (id) on delete restrict
    deferrable initially deferred,
  file_name text not null check (length(file_name) <= 200),
  sheet_row int not null check (sheet_row >= 2),
  -- Every column of the county's row, by its heading.
  record jsonb not null check (jsonb_typeof(record) = 'object'),
  differences jsonb not null default '{}' check (jsonb_typeof(differences) = 'object'),
  needs_review boolean not null default false,
  reviewed_at timestamptz,
  -- No foreign key: the record must outlive the account.
  reviewed_by uuid,
  reviewer_email text not null default '',
  created_at timestamptz not null default now()
);
create index county_permit_records_permit_idx on public.county_permit_records (permit_id, seq desc);
create index county_permit_records_import_idx on public.county_permit_records (import_id);
create index county_permit_records_open_idx on public.county_permit_records (seq)
  where needs_review and reviewed_at is null;

alter table public.county_permit_records enable row level security;
revoke all on public.county_permit_records from anon, authenticated;
revoke insert, update, delete, truncate on public.county_permit_records from service_role;
grant select on public.county_permit_records to authenticated;
create policy "admins read county records" on public.county_permit_records
  for select to authenticated using ((select private.is_admin()));
create policy "live session only" on public.county_permit_records
  as restrictive for all to authenticated
  using ((select private.session_is_live())) with check ((select private.session_is_live()));

-- The county's row never changes. Only an open review can be closed, once.
create function public.guard_county_record() returns trigger
language plpgsql set search_path = '' as $$
declare
  review constant text[] := array['reviewed_at', 'reviewed_by', 'reviewer_email'];
begin
  if old.needs_review and old.reviewed_at is null and new.reviewed_at is not null
     and to_jsonb(new) - review = to_jsonb(old) - review then
    return new;
  end if;
  raise exception 'Records in % are permanent', tg_table_name using errcode = 'insufficient_privilege';
end $$;
revoke execute on function public.guard_county_record() from public, anon, authenticated;

create trigger county_permit_records_guard before update on public.county_permit_records
  for each row execute function public.guard_county_record();
create trigger county_permit_records_permanent before delete on public.county_permit_records
  for each row execute function public.refuse_history_change();
create trigger county_permit_records_no_truncate before truncate on public.county_permit_records
  for each statement execute function public.refuse_history_change();

-- ----------------------------------------------------------------- Comparing
create function private.plain_text(p text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'));
$$;

/* Two county rows: every column that differs, ignoring only spacing. */
create function private.county_row_differences(p_before jsonb, p_after jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(
    jsonb_object_agg(k, jsonb_build_object('from', coalesce(p_before ->> k, ''), 'to', coalesce(p_after ->> k, ''))),
    '{}'::jsonb)
  from (select jsonb_object_keys(p_before || p_after) as k) keys
  where private.plain_text(p_before ->> k) is distinct from private.plain_text(p_after ->> k);
$$;

/*
 * A permit no county row has been seen for, such as one typed by hand: what the
 * app holds against what the county says. Capitals and spacing don't count.
 */
create function private.county_permit_differences(p public.permits, p_values jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(
    jsonb_object_agg(f.label, jsonb_build_object('from', f.ours, 'to', f.theirs)), '{}'::jsonb)
  from (values
    ('Address', p.address, coalesce(p_values ->> 'address', '')),
    ('City', p.city, coalesce(p_values ->> 'city', '')),
    ('Project type', p.project_type, coalesce(p_values ->> 'project_type', '')),
    ('Issue date', p.issue_date::text, coalesce(p_values ->> 'issue_date', '')),
    ('Applicant', p.applicant, coalesce(p_values ->> 'applicant', '')),
    ('Description', p.description, coalesce(p_values ->> 'description', ''))
  ) as f(label, ours, theirs)
  where lower(private.plain_text(f.ours)) is distinct from lower(private.plain_text(f.theirs));
$$;

-- ----------------------------------------------------------------- Importing
/*
 * Preview (p_commit false) and import (p_commit true) share these rules. Every
 * row of the file is sent, so a permit already held is compared even when its
 * row would not be imported today.
 */
create function private.import_county_permits(
  p_rows jsonb, p_commit boolean, p_file_name text, p_file_sha256 text,
  p_authority_id uuid, p_source_url text
) returns table (row_number int, outcome text, differences jsonb)
language plpgsql security definer set search_path = '' as $$
declare
  item jsonb;
  kind text;
  number_key text;
  existing public.permits;
  latest jsonb;
  county uuid;
  batch uuid := gen_random_uuid();
  file_label text := left(coalesce(p_file_name, ''), 200);
  seen_file boolean;
  new_permit uuid;
  imported int := 0;
  duplicates int := 0;
  failures int := 0;
  invalid int := 0;
  changed int := 0;
  removed_skipped int := 0;
  left_out int := 0;
begin
  if not private.is_admin() then
    raise exception 'Only admins can import permits' using errcode = 'insufficient_privilege';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 5000 then
    raise exception 'Import at most 5000 rows' using errcode = 'check_violation';
  end if;
  select a.county_id into county from public.permit_authorities a
   where a.id = p_authority_id and a.active;
  if county is null then
    raise exception 'That authority is not active' using errcode = 'check_violation';
  end if;
  if p_file_sha256 is null or p_file_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'The file has no fingerprint' using errcode = 'check_violation';
  end if;

  -- One county import at a time, so two uploads can't flag the same change twice.
  if p_commit then
    perform pg_advisory_xact_lock(hashtext('county_import'));
  end if;
  -- A file already imported was compared then. It raises nothing new.
  seen_file := exists (select 1 from public.permit_imports i where i.file_sha256 = p_file_sha256);

  for item in select value from jsonb_array_elements(p_rows) loop
    row_number := (item ->> 'row')::int;
    differences := '{}'::jsonb;
    kind := item ->> 'kind';
    number_key := lower(private.plain_text(item ->> 'permit_number'));
    existing := null;
    if number_key <> '' and kind in ('import', 'left_out', 'invalid') then
      select * into existing from public.permits p
       where p.removed_at is null and p.issuing_authority_id = p_authority_id
         and lower(regexp_replace(btrim(p.permit_number), '\s+', ' ', 'g')) = number_key;
    end if;

    begin
      if existing.id is not null then
        latest := null;
        select r.record into latest from public.county_permit_records r
         where r.permit_id = existing.id order by r.seq desc limit 1;
        if not seen_file then
          differences := case
            when latest is null then private.county_permit_differences(existing, item -> 'compare')
            else private.county_row_differences(latest, item -> 'record')
          end;
        end if;
        if differences <> '{}'::jsonb then
          outcome := 'changed';
        elsif exists (
          select 1 from public.county_permit_records r
           where r.permit_id = existing.id and r.needs_review and r.reviewed_at is null
        ) then
          outcome := 'awaiting_review';
        else
          outcome := 'duplicate';
        end if;
        -- A change is kept, and so is the first county row behind a permit.
        if p_commit and (outcome = 'changed' or (latest is null and not seen_file)) then
          insert into public.county_permit_records
            (permit_id, import_id, file_name, sheet_row, record, differences, needs_review)
          values (existing.id, batch, file_label, row_number, item -> 'record', differences,
                  differences <> '{}'::jsonb);
        end if;
      elsif kind = 'repeat' then
        outcome := 'duplicate';
      elsif kind = 'left_out' then
        outcome := 'left_out';
      elsif number_key <> '' and exists (
        select 1 from public.permits p
         where p.removed_at is not null and p.issuing_authority_id = p_authority_id
           and lower(regexp_replace(btrim(p.permit_number), '\s+', ' ', 'g')) = number_key
      ) then
        outcome := 'previously_removed';
      elsif kind is distinct from 'import' then
        outcome := 'invalid';
      elsif not p_commit then
        outcome := 'ready';
      else
        insert into public.permits (
          permit_number, issuing_authority_id, address, city, county_id, project_type,
          issue_date, applicant, description, source_url, import_id
        ) values (
          item ->> 'permit_number', p_authority_id, item #>> '{compare,address}',
          item #>> '{compare,city}', county, item #>> '{compare,project_type}',
          (item #>> '{compare,issue_date}')::date, coalesce(item #>> '{compare,applicant}', ''),
          item #>> '{compare,description}', p_source_url, batch
        ) returning id into new_permit;
        insert into public.county_permit_records
          (permit_id, import_id, file_name, sheet_row, record)
        values (new_permit, batch, file_label, row_number, item -> 'record');
        outcome := 'imported';
      end if;
    exception
      -- The row's own writes are undone; the other rows carry on.
      when unique_violation then outcome := 'duplicate';
      when others then outcome := 'failed';
    end;

    imported := imported + (outcome = 'imported')::int;
    duplicates := duplicates + (outcome in ('duplicate', 'awaiting_review'))::int;
    failures := failures + (outcome = 'failed')::int;
    invalid := invalid + (outcome = 'invalid')::int;
    changed := changed + (outcome = 'changed')::int;
    removed_skipped := removed_skipped + (outcome = 'previously_removed')::int;
    left_out := left_out + (outcome = 'left_out')::int;
    return next;
  end loop;

  if p_commit then
    insert into public.permit_imports (
      id, imported_by, importer_email, file_name, format, file_sha256, source_url,
      imported_count, duplicate_count, failed_count, invalid_count,
      changed_count, removed_skipped_count, left_out_count
    ) values (
      batch, auth.uid(),
      coalesce((select u.email from public.users u where u.id = auth.uid()), ''),
      file_label, 'county', p_file_sha256, coalesce(p_source_url, ''),
      imported, duplicates, failures, invalid, changed, removed_skipped, left_out
    );
  end if;
end $$;

create function public.import_county_permits(
  p_rows jsonb, p_commit boolean, p_file_name text, p_file_sha256 text,
  p_authority_id uuid, p_source_url text
) returns table (row_number int, outcome text, differences jsonb)
language sql security invoker set search_path = '' as $$
  select * from private.import_county_permits(
    p_rows, p_commit, p_file_name, p_file_sha256, p_authority_id, p_source_url);
$$;

-- ----------------------------------------------------------------- Reviewing
create function private.review_county_change(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then
    raise exception 'Only admins can review county changes' using errcode = 'insufficient_privilege';
  end if;
  update public.county_permit_records r
     set reviewed_at = now(), reviewed_by = auth.uid(),
         reviewer_email = coalesce((select u.email from public.users u where u.id = auth.uid()), '')
   where r.id = p_id and r.needs_review and r.reviewed_at is null;
  return found;
end $$;

create function public.review_county_change(p_id uuid) returns boolean
language sql security invoker set search_path = '' as $$
  select private.review_county_change(p_id);
$$;

revoke execute on function
  private.plain_text(text),
  private.county_row_differences(jsonb, jsonb),
  private.county_permit_differences(public.permits, jsonb),
  private.import_county_permits(jsonb, boolean, text, text, uuid, text),
  private.review_county_change(uuid),
  public.import_county_permits(jsonb, boolean, text, text, uuid, text),
  public.review_county_change(uuid)
from public, anon, authenticated;
grant execute on function
  private.import_county_permits(jsonb, boolean, text, text, uuid, text),
  private.review_county_change(uuid),
  public.import_county_permits(jsonb, boolean, text, text, uuid, text),
  public.review_county_change(uuid)
to authenticated;
