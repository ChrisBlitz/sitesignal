-- M29: the pipeline that runs without anyone signed in.
--
-- Collection from the county's public map service, a record of every run, and
-- automatic matching behind a switch that starts off. Nothing here confirms a
-- business, verifies a contact, qualifies a lead or sends an email. Nothing
-- existing is deleted or rewritten.

-- ---------------------------------------------------------------- Collecting

alter table public.permit_imports drop constraint permit_imports_format_check;
alter table public.permit_imports add constraint permit_imports_format_check
  check (format in ('csv', 'county', 'service'));

/*
 * As before. A row from the map service and one from a spreadsheet hold
 * different columns, so between the two only what both state is compared.
 */
create or replace function private.county_row_differences(p_before jsonb, p_after jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(
    jsonb_object_agg(k, jsonb_build_object('from', coalesce(p_before ->> k, ''), 'to', coalesce(p_after ->> k, ''))),
    '{}'::jsonb)
  from (select jsonb_object_keys(p_before || p_after) as k) keys
  where k <> '_source'
    and ((p_before ? '_source') = (p_after ? '_source')
         or k in ('Permit Work Class', 'Permit Description'))
    and private.plain_text(p_before ->> k) is distinct from private.plain_text(p_after ->> k);
$$;

create or replace function private.import_county_permits(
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
  -- The scheduled collection has no signed-in user; only the server key is one.
  collecting boolean := coalesce(auth.role(), '') = 'service_role';
begin
  if not (private.is_admin() or collecting) then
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
        -- A spreadsheet row also follows a row from the county's map service,
        -- which has no structure type or applicant.
        if p_commit and (outcome = 'changed' or (not seen_file and (
             latest is null or (latest ? '_source' and not (item -> 'record') ? '_source')))) then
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
      case when collecting then 'Automatic collection'
           else coalesce((select u.email from public.users u where u.id = auth.uid()), '') end,
      file_label, case when collecting then 'service' else 'county' end, p_file_sha256, coalesce(p_source_url, ''),
      imported, duplicates, failures, invalid, changed, removed_skipped, left_out
    );
  end if;
end $$;


grant execute on function
  private.import_county_permits(jsonb, boolean, text, text, uuid, text),
  public.import_county_permits(jsonb, boolean, text, text, uuid, text)
to service_role;

-- ---------------------------------------------------------------------- Runs

create table public.pipeline_runs (
  id uuid primary key default gen_random_uuid(),
  trigger text not null check (trigger in ('schedule', 'manual')),
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  seq bigint generated always as identity
);

create table public.pipeline_steps (
  id bigint generated always as identity primary key,
  run_id uuid not null references public.pipeline_runs (id),
  stage text not null check (stage in ('collect', 'research', 'evaluate', 'match', 'reports')),
  outcome text not null check (outcome in ('ok', 'failed', 'skipped')),
  attempts int not null default 1 check (attempts between 0 and 20),
  counts jsonb not null default '{}' check (jsonb_typeof(counts) = 'object'),
  detail text not null default '' check (length(detail) <= 500),
  duration_ms int not null default 0 check (duration_ms >= 0),
  at timestamptz not null default clock_timestamp()
);
create index pipeline_steps_run_idx on public.pipeline_steps (run_id);
create index pipeline_steps_stage_idx on public.pipeline_steps (stage, id desc);

create table public.pipeline_settings (
  one boolean primary key default true check (one),
  auto_matching boolean not null default false,
  updated_by_email text not null default '',
  updated_at timestamptz not null default clock_timestamp()
);
insert into public.pipeline_settings default values;

create table public.pipeline_setting_events (
  id bigint generated always as identity primary key,
  auto_matching boolean not null,
  reason text not null check (length(reason) <= 500),
  actor_id uuid,
  actor_email text not null default '',
  at timestamptz not null default clock_timestamp()
);

do $$
declare
  target text;
begin
  foreach target in array array[
    'pipeline_runs', 'pipeline_steps', 'pipeline_settings', 'pipeline_setting_events']
  loop
    execute format('alter table public.%I enable row level security', target);
    execute format('revoke all on public.%I from anon, authenticated', target);
    execute format('revoke insert, update, delete, truncate on public.%I from service_role', target);
    execute format('grant select on public.%I to authenticated, service_role', target);
    execute format(
      'create policy "admins read" on public.%I for select to authenticated using ((select private.is_admin()))',
      target);
    execute format(
      'create policy "live session only" on public.%I as restrictive for all to authenticated '
      'using ((select private.session_is_live())) with check ((select private.session_is_live()))',
      target);
  end loop;
end $$;

create trigger pipeline_setting_events_permanent before update or delete on public.pipeline_setting_events
  for each row execute function public.refuse_history_change();
create trigger pipeline_setting_events_no_truncate before truncate on public.pipeline_setting_events
  for each statement execute function public.refuse_history_change();

create function private.require_pipeline() returns void
language plpgsql stable set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the scheduled pipeline can do this' using errcode = 'insufficient_privilege';
  end if;
end $$;

/*
 * One run at a time. A run that never finished stops counting after two hours,
 * so an interrupted one does not block the next day's.
 */
create function private.pipeline_start(p_trigger text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  run uuid;
begin
  perform private.require_pipeline();
  perform pg_advisory_xact_lock(hashtext('pipeline'));
  if exists (
    select 1 from public.pipeline_runs r
     where r.finished_at is null and r.started_at > clock_timestamp() - interval '2 hours'
  ) then
    return jsonb_build_object('result', 'busy');
  end if;
  insert into public.pipeline_runs (trigger) values (p_trigger) returning id into run;
  return jsonb_build_object('result', 'started', 'runId', run);
end $$;

create function private.pipeline_step(
  p_run_id uuid, p_stage text, p_outcome text, p_attempts int, p_counts jsonb,
  p_detail text, p_duration_ms int
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_pipeline();
  insert into public.pipeline_steps (run_id, stage, outcome, attempts, counts, detail, duration_ms)
  values (p_run_id, p_stage, p_outcome, p_attempts, coalesce(p_counts, '{}'),
          left(coalesce(p_detail, ''), 500), greatest(coalesce(p_duration_ms, 0), 0));
end $$;

create function private.pipeline_finish(p_run_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_pipeline();
  update public.pipeline_runs set finished_at = clock_timestamp()
   where id = p_run_id and finished_at is null;
end $$;

-- ------------------------------------------------------------------ Matching

-- An assignment made by the pipeline has no person behind it.
alter table public.lead_assignments alter column assigned_by drop not null;

/*
 * Each qualified lead with an open spot, and the companies that could take it.
 * A company an admin took off a lead is not offered it again.
 */
create function private.open_matches()
returns table (lead_id uuid, spots int, companies uuid[])
language sql stable security definer set search_path = '' as $$
  select l.id,
         3 - (select count(*)::int from public.lead_assignments a where a.lead_id = l.id),
         array(
           select c.id from public.companies c
            where private.assignment_problem(l.id, c.id, now()) is null
              and not exists (
                select 1 from public.assignment_events e
                 where e.lead_id = l.id and e.company_id = c.id and e.reason = 'removed_by_admin')
            order by c.id)
    from public.leads l
   where l.qualified_at is not null and l.invalidated_at is null
   order by l.qualified_at, l.id;
$$;

/*
 * Assigns where there is nothing to decide: every eligible company fits in the
 * open spots. When more want a lead than it has spots, an admin chooses.
 */
create function private.auto_assign() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  item record;
  company uuid;
  assigned int := 0;
  conflicts int := 0;
  unmatched int := 0;
begin
  perform private.require_pipeline();
  if not (select s.auto_matching from public.pipeline_settings s for share) then
    return jsonb_build_object('enabled', false, 'assigned', 0, 'conflicts', 0, 'unmatched', 0);
  end if;
  perform pg_advisory_xact_lock(hashtext('auto_assign'));
  -- The leads first, then each company: the order assigning by hand takes.
  perform 1 from public.leads l
    where l.qualified_at is not null and l.invalidated_at is null order by l.id for update;
  for item in select * from private.open_matches() loop
    if item.spots <= 0 then
      continue;
    elsif cardinality(item.companies) = 0 then
      unmatched := unmatched + 1;
    elsif cardinality(item.companies) > item.spots then
      conflicts := conflicts + 1;
    else
      foreach company in array item.companies loop
        perform 1 from public.companies c where c.id = company for share;
        continue when private.assignment_problem(item.lead_id, company, clock_timestamp()) is not null;
        insert into public.lead_assignments (lead_id, company_id, assigned_by, assigned_by_email)
        values (item.lead_id, company, null, 'Automatic matching');
        perform private.record_assignment_event(item.lead_id, company, 'assigned', '');
        assigned := assigned + 1;
      end loop;
    end if;
  end loop;
  return jsonb_build_object('enabled', true, 'assigned', assigned, 'conflicts', conflicts, 'unmatched', unmatched);
end $$;

/* Leads an admin has to place: more eligible companies than open spots. */
create function private.match_conflicts()
returns table (lead_id uuid, business_name text, spots int, eligible int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() or not private.session_is_live() then
    raise exception 'Only admins can match leads' using errcode = 'insufficient_privilege';
  end if;
  return query
  select m.lead_id, l.business_name, m.spots, cardinality(m.companies)
    from private.open_matches() m join public.leads l on l.id = m.lead_id
   where m.spots > 0 and cardinality(m.companies) > m.spots;
end $$;

/* Returns saved, or unchanged when it was already so. */
create function private.set_auto_matching(p_enabled boolean, p_reason text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  why text := btrim(coalesce(p_reason, ''));
begin
  perform private.require_identity_admin();
  if p_enabled is null or private.is_blank(why) or length(why) > 500 then
    raise exception 'Say why, in up to 500 characters' using errcode = 'check_violation';
  end if;
  update public.pipeline_settings set
    auto_matching = p_enabled, updated_at = clock_timestamp(),
    updated_by_email = coalesce((select u.email from public.users u where u.id = auth.uid()), '')
   where auto_matching <> p_enabled;
  if not found then
    return 'unchanged';
  end if;
  insert into public.pipeline_setting_events (auto_matching, reason, actor_id, actor_email)
  values (p_enabled, why, auth.uid(),
          coalesce((select u.email from public.users u where u.id = auth.uid()), ''));
  return 'saved';
end $$;

create function public.pipeline_start(p_trigger text) returns jsonb
language sql security invoker set search_path = '' as $$ select private.pipeline_start(p_trigger); $$;
create function public.pipeline_step(
  p_run_id uuid, p_stage text, p_outcome text, p_attempts int, p_counts jsonb,
  p_detail text, p_duration_ms int
) returns void language sql security invoker set search_path = '' as $$
  select private.pipeline_step(p_run_id, p_stage, p_outcome, p_attempts, p_counts, p_detail, p_duration_ms);
$$;
create function public.pipeline_finish(p_run_id uuid) returns void
language sql security invoker set search_path = '' as $$ select private.pipeline_finish(p_run_id); $$;
create function public.auto_assign() returns jsonb
language sql security invoker set search_path = '' as $$ select private.auto_assign(); $$;
create function public.match_conflicts()
returns table (lead_id uuid, business_name text, spots int, eligible int)
language sql security invoker set search_path = '' as $$ select * from private.match_conflicts(); $$;
create function public.set_auto_matching(p_enabled boolean, p_reason text) returns text
language sql security invoker set search_path = '' as $$
  select private.set_auto_matching(p_enabled, p_reason);
$$;

revoke execute on function
  private.require_pipeline(), private.pipeline_start(text),
  private.pipeline_step(uuid, text, text, int, jsonb, text, int), private.pipeline_finish(uuid),
  private.open_matches(), private.auto_assign(), private.match_conflicts(),
  private.set_auto_matching(boolean, text),
  public.pipeline_start(text), public.pipeline_step(uuid, text, text, int, jsonb, text, int),
  public.pipeline_finish(uuid), public.auto_assign(), public.match_conflicts(),
  public.set_auto_matching(boolean, text)
from public, anon, authenticated, service_role;
grant execute on function
  private.pipeline_start(text), private.pipeline_step(uuid, text, text, int, jsonb, text, int),
  private.pipeline_finish(uuid), private.auto_assign(),
  public.pipeline_start(text), public.pipeline_step(uuid, text, text, int, jsonb, text, int),
  public.pipeline_finish(uuid), public.auto_assign()
to service_role;
grant execute on function
  private.match_conflicts(), private.set_auto_matching(boolean, text),
  public.match_conflicts(), public.set_auto_matching(boolean, text)
to authenticated;
