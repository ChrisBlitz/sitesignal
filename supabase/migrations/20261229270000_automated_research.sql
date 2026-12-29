-- M28: automated business research from public listings.
--
-- Research only. Nothing here confirms a business, verifies a contact or changes
-- leads, qualification, delivery or billing. The most it writes outside its own
-- tables is a *proposed* candidate with its evidence, for an admin to decide on.
-- Admin only; written through the two functions below.

create table public.source_snapshots (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('overture', 'nppes')),
  release text not null check (length(release) <= 100),
  license text not null check (length(license) <= 500),
  checksum text not null check (checksum ~ '^[0-9a-f]{64}$'),
  /* Records read from the source, before keeping only those at permit addresses. */
  raw_count int not null check (raw_count >= 0),
  record_count int not null check (record_count >= 0),
  loaded_at timestamptz not null default clock_timestamp(),
  seq bigint generated always as identity
);

create table public.source_listings (
  id bigint generated always as identity primary key,
  snapshot_id uuid not null references public.source_snapshots (id) on delete cascade,
  provider text not null check (provider in ('overture', 'nppes')),
  record_id text not null check (length(record_id) <= 100),
  origin text not null check (length(origin) <= 100),
  license text not null check (length(license) <= 100),
  name text not null check (length(name) <= 200 and not private.is_blank(name)),
  street text not null check (length(street) <= 300),
  city text not null default '' check (length(city) <= 100),
  zip text not null default '' check (length(zip) <= 10),
  category text not null default '' check (length(category) <= 200),
  served text not null check (served in ('medical', 'office', 'unknown', 'not_served')),
  phone text not null default '' check (length(phone) <= 40),
  website text not null default '' check (website = '' or (website ~* '^https?://[^[:space:]]+$' and length(website) <= 500)),
  email text not null default '' check (length(email) <= 254),
  updated_on date,
  unique (snapshot_id, record_id)
);

create table public.research_runs (
  id uuid primary key default gen_random_uuid(),
  rules_version text not null check (length(rules_version) <= 20),
  started_at timestamptz not null default clock_timestamp(),
  counts jsonb not null default '{}',
  -- Sources that could not be loaded, and why.
  errors jsonb not null default '[]',
  seq bigint generated always as identity
);

create table public.research_findings (
  permit_id uuid primary key references public.permits (id) on delete cascade,
  run_id uuid not null references public.research_runs (id),
  rules_version text not null,
  input_hash text not null,
  failed boolean not null default false,
  failure text not null default '' check (length(failure) <= 500),
  grade text check (grade in ('A', 'B', 'C', 'D')),
  served text not null default 'unknown' check (served in ('medical', 'office', 'unknown', 'not_served')),
  business_name text not null default '' check (length(business_name) <= 200),
  reasons text[] not null default '{}',
  matches jsonb not null default '[]',
  candidate_id uuid references public.business_candidates (id) on delete set null,
  checked_at timestamptz not null default clock_timestamp(),
  check (failed = (grade is null))
);

do $$
declare
  target text;
begin
  foreach target in array array['source_snapshots', 'source_listings', 'research_runs', 'research_findings']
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

-- ------------------------------------------------------------------ Erased contacts

/* A number or address an admin erased, or that asked not to be contacted, is not kept here either. */
create function private.is_removed_contact(p_kind text, p_value text) returns boolean
language sql stable security definer set search_path = '' as $$
  select btrim(coalesce(p_value, '')) <> '' and exists (
    select 1 from private.removed_contacts r
     where r.hash = private.removed_hash(p_kind, p_value) and r.lifted_at is null);
$$;

create function private.without_removed(p_matches jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(m.item || jsonb_build_object(
    'phones', (select coalesce(jsonb_agg(v), '[]') from jsonb_array_elements_text(m.item -> 'phones') v
                where not private.is_removed_contact('phone', v)),
    'emails', (select coalesce(jsonb_agg(v), '[]') from jsonb_array_elements_text(m.item -> 'emails') v
                where not private.is_removed_contact('email', v))
  ) order by m.n), '[]')
  from jsonb_array_elements(p_matches) with ordinality as m(item, n);
$$;

create function private.scrub_removed_research() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.source_listings set phone = ''
   where phone <> '' and private.is_removed_contact('phone', phone);
  update public.source_listings set email = ''
   where email <> '' and private.is_removed_contact('email', email);
  update public.research_findings f set matches = private.without_removed(f.matches)
   where f.matches <> private.without_removed(f.matches);
  return null;
end $$;
create trigger removed_contacts_scrub_research after insert or update on private.removed_contacts
  for each statement execute function private.scrub_removed_research();

-- ------------------------------------------------------------------ Writing

/* The research script has no signed-in user: it holds the server key. */
create function private.require_research_actor() returns void
language plpgsql stable set search_path = '' as $$
begin
  if not (private.is_admin() or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'Only admins can run research' using errcode = 'insufficient_privilege';
  end if;
end $$;

/*
 * Replaces a provider's listings with a complete new set, in one transaction.
 * The same set again changes nothing. A source that has suddenly shrunk is
 * refused unless forced, and the listings already held stay in use.
 */
create function private.load_source_snapshot(
  p_provider text, p_release text, p_license text, p_checksum text,
  p_raw_count int, p_rows jsonb, p_force boolean
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  held public.source_snapshots;
  fresh uuid;
  total int;
begin
  perform private.require_research_actor();
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 50000 then
    raise exception 'Load at most 50000 listings' using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtext('source_snapshot'));
  select * into held from public.source_snapshots s where s.provider = p_provider order by s.seq desc limit 1;
  if held.checksum = p_checksum then
    return jsonb_build_object('status', 'unchanged', 'count', held.record_count);
  end if;
  if held.id is not null and p_raw_count < held.raw_count * 0.8 and not coalesce(p_force, false) then
    return jsonb_build_object('status', 'shrunk', 'count', held.record_count, 'was', held.raw_count, 'now', p_raw_count);
  end if;

  insert into public.source_snapshots (provider, release, license, checksum, raw_count, record_count)
  values (p_provider, p_release, p_license, p_checksum, p_raw_count, jsonb_array_length(p_rows))
  returning id into fresh;
  insert into public.source_listings
    (snapshot_id, provider, record_id, origin, license, name, street, city, zip,
     category, served, phone, website, email, updated_on)
  select fresh, p_provider, r ->> 'recordId', r ->> 'origin', r ->> 'license', r ->> 'name',
         r ->> 'street', coalesce(r ->> 'city', ''), coalesce(r ->> 'zip', ''), coalesce(r ->> 'category', ''),
         r ->> 'served',
         case when private.is_removed_contact('phone', r ->> 'phone') then '' else coalesce(r ->> 'phone', '') end,
         coalesce(r ->> 'website', ''),
         case when private.is_removed_contact('email', r ->> 'email') then '' else coalesce(r ->> 'email', '') end,
         nullif(r ->> 'updatedOn', '')::date
    from jsonb_array_elements(p_rows) r
  on conflict (snapshot_id, record_id) do nothing;
  get diagnostics total = row_count;
  update public.source_snapshots set record_count = total where id = fresh;
  -- Only the current listings are kept. The snapshot rows remain as the record of what was read.
  delete from public.source_listings l where l.provider = p_provider and l.snapshot_id <> fresh;
  return jsonb_build_object('status', 'loaded', 'count', total);
end $$;

/*
 * Proposes the business a finding points to. Never confirms it. A business
 * already listed for the permit under that name, rejected ones included, is left
 * exactly as it is.
 */
create function private.propose_from_research(p_permit_id uuid, p_values jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  p public.permits;
  target uuid;
  candidate uuid;
  wanted text := btrim(regexp_replace(p_values ->> 'name', '\s+', ' ', 'g'));
  item jsonb;
begin
  select * into p from public.permits x where x.id = p_permit_id and x.removed_at is null for share;
  if not found or exists (
    select 1 from public.business_candidates c
     where c.permit_id = p_permit_id
       and (c.status = 'confirmed' or private.business_has_name(c.business_id, wanted))
  ) then
    return null;
  end if;

  -- A record is reused only when the name and also the address agree; a similar name alone never joins two.
  select b.id into target
    from public.businesses b
    join public.business_candidates c on c.business_id = b.id
    join public.permits other on other.id = c.permit_id
   where b.merged_into_id is null and private.business_key(b.name) = private.business_key(wanted)
     and private.identity_address(other) = private.identity_address(p)
   order by b.created_at limit 1;
  if target is null then
    insert into public.businesses (name, website) values (wanted, coalesce(p_values ->> 'website', ''))
    returning id into target;
    insert into public.identity_events (kind, business_id, permit_id, actor_email)
    values ('business_added', target, p.id, 'Automated research');
  end if;

  insert into public.business_candidates (permit_id, business_id, role)
  values (p.id, target, 'unknown')
  returning id into candidate;
  insert into public.identity_events (kind, business_id, candidate_id, permit_id, snapshot, actor_email)
  values ('candidate_added', target, candidate, p.id, '{"role": "unknown"}', 'Automated research');

  for item in select value from jsonb_array_elements(p_values -> 'evidence') loop
    if item ->> 'kind' not in ('public_registry', 'other_public_source') then
      raise exception 'Automated research records public sources only' using errcode = 'check_violation';
    end if;
    insert into public.candidate_evidence
      (candidate_id, kind, source_url, statement, names_address, names_unit, checked_address, observed_on)
    values (candidate, item ->> 'kind', item ->> 'sourceUrl', left(item ->> 'statement', 1000), true,
            coalesce((item ->> 'namesUnit')::boolean, false), private.identity_address(p),
            (item ->> 'observedOn')::date);
    insert into public.identity_events (kind, business_id, candidate_id, permit_id, actor_email)
    values ('evidence_added', target, candidate, p.id, 'Automated research');
  end loop;
  return candidate;
end $$;

/*
 * Saves a run. A finding is rewritten only when what went into it changed, when
 * it failed before, or when it has not been looked at for 90 days, so the same
 * data run twice writes no finding and proposes nothing.
 */
create function private.save_research_findings(p_rules text, p_findings jsonb, p_counts jsonb, p_errors jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  run uuid;
  item jsonb;
  held public.research_findings;
  made uuid;
  permit uuid;
  written int := 0;
  unchanged int := 0;
  proposed int := 0;
  failed_count int := 0;
begin
  perform private.require_research_actor();
  if jsonb_typeof(p_findings) is distinct from 'array' or jsonb_array_length(p_findings) > 5000 then
    raise exception 'Save at most 5000 findings' using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtext('research_run'));
  insert into public.research_runs (rules_version, errors)
  values (p_rules, coalesce(p_errors, '[]')) returning id into run;

  for item in select value from jsonb_array_elements(p_findings) loop
    permit := (item ->> 'permitId')::uuid;
    held := null;
    select * into held from public.research_findings f where f.permit_id = permit;
    if held.permit_id is not null and not held.failed
       and not coalesce((item ->> 'failed')::boolean, false)
       and held.input_hash = item ->> 'inputHash'
       and held.checked_at > clock_timestamp() - interval '90 days' then
      unchanged := unchanged + 1;
      continue;
    end if;
    begin
      made := null;
      if item ? 'proposal' then
        made := private.propose_from_research(permit, item -> 'proposal');
      end if;
      insert into public.research_findings as f
        (permit_id, run_id, rules_version, input_hash, failed, failure, grade, served,
         business_name, reasons, matches, candidate_id)
      values (
        permit, run, p_rules, item ->> 'inputHash', coalesce((item ->> 'failed')::boolean, false),
        left(coalesce(item ->> 'failure', ''), 500), item ->> 'grade', coalesce(item ->> 'served', 'unknown'),
        left(coalesce(item ->> 'businessName', ''), 200),
        array(select jsonb_array_elements_text(coalesce(item -> 'reasons', '[]'))),
        private.without_removed(coalesce(item -> 'matches', '[]')), made
      )
      on conflict (permit_id) do update set
        run_id = excluded.run_id, rules_version = excluded.rules_version, input_hash = excluded.input_hash,
        failed = excluded.failed, failure = excluded.failure, grade = excluded.grade, served = excluded.served,
        business_name = excluded.business_name, reasons = excluded.reasons, matches = excluded.matches,
        candidate_id = coalesce(excluded.candidate_id, f.candidate_id), checked_at = clock_timestamp();
      written := written + 1;
      proposed := proposed + (made is not null)::int;
      failed_count := failed_count + coalesce((item ->> 'failed')::boolean, false)::int;
    exception when others then
      -- This permit's writes are undone; it is recorded as failed and tried again next run.
      failed_count := failed_count + 1;
      if exists (select 1 from public.permits p where p.id = permit) then
        insert into public.research_findings (permit_id, run_id, rules_version, input_hash, failed, failure)
        values (permit, run, p_rules, '', true, left(sqlerrm, 500))
        on conflict (permit_id) do update set
          run_id = excluded.run_id, input_hash = '', failed = true, failure = excluded.failure, grade = null,
          served = 'unknown', business_name = '', reasons = '{}', matches = '[]', checked_at = clock_timestamp();
      end if;
    end;
  end loop;

  update public.research_runs set counts = coalesce(p_counts, '{}') || jsonb_build_object(
    'written', written, 'unchanged', unchanged, 'proposed', proposed, 'failed', failed_count)
   where id = run;
  return (select counts || jsonb_build_object('runId', id) from public.research_runs where id = run);
end $$;

create function public.load_source_snapshot(
  p_provider text, p_release text, p_license text, p_checksum text,
  p_raw_count int, p_rows jsonb, p_force boolean default false
) returns jsonb language sql security invoker set search_path = '' as $$
  select private.load_source_snapshot(p_provider, p_release, p_license, p_checksum, p_raw_count, p_rows, p_force);
$$;
create function public.save_research_findings(p_rules text, p_findings jsonb, p_counts jsonb, p_errors jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.save_research_findings(p_rules, p_findings, p_counts, p_errors);
$$;

revoke execute on function
  private.is_removed_contact(text, text), private.without_removed(jsonb), private.scrub_removed_research(),
  private.require_research_actor(), private.propose_from_research(uuid, jsonb),
  private.load_source_snapshot(text, text, text, text, int, jsonb, boolean),
  private.save_research_findings(text, jsonb, jsonb, jsonb),
  public.load_source_snapshot(text, text, text, text, int, jsonb, boolean),
  public.save_research_findings(text, jsonb, jsonb, jsonb)
from public, anon, authenticated, service_role;
grant execute on function
  private.load_source_snapshot(text, text, text, text, int, jsonb, boolean),
  private.save_research_findings(text, jsonb, jsonb, jsonb),
  public.load_source_snapshot(text, text, text, text, int, jsonb, boolean),
  public.save_research_findings(text, jsonb, jsonb, jsonb)
to authenticated, service_role;
