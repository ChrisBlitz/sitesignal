-- M21: which business occupies a permit's address, and what says so.
--
-- Identification only. Nothing here reads or changes leads, lead contacts,
-- qualification, assignments, reports or billing. A location is not stored: it
-- is derived from permits with the same rule leads use. Merging two businesses
-- sets one pointer and moves nothing, so it can be undone exactly.

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) <= 200 and not private.is_blank(name)),
  legal_name text not null default '' check (length(legal_name) <= 200),
  other_names text[] not null default '{}' check (cardinality(other_names) <= 10),
  website text not null default '' check (
    website = '' or (website ~* '^https?://[^[:space:]]+$' and length(website) <= 2000)
  ),
  domain text generated always as (
    coalesce(regexp_replace(lower(substring(website from '^[a-zA-Z]+://([^/?#:]+)')), '^www\.', ''), '')
  ) stored,
  merged_into_id uuid references public.businesses (id) on delete restrict,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (merged_into_id is distinct from id)
);
create index businesses_name_idx on public.businesses (private.business_key(name));
create index businesses_merged_idx on public.businesses (merged_into_id) where merged_into_id is not null;

create table public.business_candidates (
  id uuid primary key default gen_random_uuid(),
  permit_id uuid not null references public.permits (id) on delete restrict,
  business_id uuid not null references public.businesses (id) on delete restrict,
  role text not null default 'unknown' check (
    role in ('occupant', 'owner', 'applicant_contractor', 'unknown')
  ),
  status text not null default 'proposed' check (
    status in ('proposed', 'needs_research', 'confirmed', 'rejected')
  ),
  -- No foreign key on who: the record must outlive the account.
  decided_by uuid,
  decided_at timestamptz,
  note text not null default '' check (length(note) <= 500),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (permit_id, business_id),
  check (status <> 'rejected' or not private.is_blank(note))
);
create index business_candidates_business_idx on public.business_candidates (business_id);
create index business_candidates_open_idx on public.business_candidates (status)
  where status in ('proposed', 'needs_research');

create table public.candidate_evidence (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.business_candidates (id) on delete restrict,
  kind text not null check (kind in (
    'permit_record', 'business_website', 'public_registry', 'other_public_source',
    'phone_call', 'email_reply'
  )),
  source_url text not null default '' check (
    source_url = '' or (source_url ~* '^https?://[^[:space:]]+$' and length(source_url) <= 2000)
  ),
  statement text not null check (length(statement) <= 1000 and not private.is_blank(statement)),
  names_address boolean not null default false,
  names_unit boolean not null default false,
  -- The permit's address when this was checked. It stops counting if that changes.
  checked_address text not null,
  observed_on date not null check (observed_on >= date '2000-01-01'),
  added_by uuid,
  added_at timestamptz not null default clock_timestamp(),
  check (kind not in ('business_website', 'public_registry', 'other_public_source') or source_url <> ''),
  check (names_address or not names_unit)
);
create index candidate_evidence_candidate_idx on public.candidate_evidence (candidate_id);

create table public.identity_events (
  id bigint generated always as identity primary key,
  -- No foreign keys: the history must outlive what it describes.
  business_id uuid,
  candidate_id uuid,
  permit_id uuid,
  kind text not null check (kind in (
    'business_added', 'candidate_added', 'evidence_added', 'proposed', 'needs_research',
    'confirmed', 'rejected', 'described', 'merged', 'unmerged', 'marked_different',
    'address_changed'
  )),
  note text not null default '' check (length(note) <= 500),
  actor_id uuid,
  actor_email text not null default '',
  snapshot jsonb not null default '{}',
  at timestamptz not null default clock_timestamp()
);
create index identity_events_permit_idx on public.identity_events (permit_id);
create index identity_events_business_idx on public.identity_events (business_id);

-- ------------------------------------------------------------------ Access

do $$
declare
  target text;
begin
  foreach target in array array['businesses', 'business_candidates', 'candidate_evidence', 'identity_events']
  loop
    execute format('alter table public.%I enable row level security', target);
    execute format('revoke all on public.%I from anon, authenticated', target);
    -- Written only through the functions below, the server key included.
    execute format('revoke insert, update, delete, truncate on public.%I from service_role', target);
    execute format('grant select on public.%I to authenticated', target);
    execute format(
      'create policy "admins read" on public.%I for select to authenticated using ((select private.is_admin()))',
      target);
    execute format(
      'create policy "live session only" on public.%I as restrictive for all to authenticated '
      'using ((select private.session_is_live())) with check ((select private.session_is_live()))',
      target);
  end loop;
end $$;

create trigger candidate_evidence_permanent before update or delete on public.candidate_evidence
  for each row execute function public.refuse_history_change();
create trigger candidate_evidence_no_truncate before truncate on public.candidate_evidence
  for each statement execute function public.refuse_history_change();
create trigger identity_events_permanent before update or delete on public.identity_events
  for each row execute function public.refuse_history_change();
create trigger identity_events_no_truncate before truncate on public.identity_events
  for each statement execute function public.refuse_history_change();

-- ------------------------------------------------------------------ Helpers

create function private.require_identity_admin() returns void
language plpgsql stable set search_path = '' as $$
begin
  if not private.is_admin() then
    raise exception 'Only admins can identify businesses' using errcode = 'insufficient_privilege';
  end if;
end $$;

create function private.identity_address(p public.permits) returns text
language sql immutable set search_path = '' as $$
  select private.text_key(p.address || ', ' || p.city);
$$;

create function private.log_identity(
  p_kind text, p_business uuid, p_candidate uuid, p_permit uuid,
  p_note text default '', p_snapshot jsonb default '{}'
) returns void
language sql security definer set search_path = '' as $$
  insert into public.identity_events
    (kind, business_id, candidate_id, permit_id, note, snapshot, actor_id, actor_email)
  values (p_kind, p_business, p_candidate, p_permit, coalesce(p_note, ''), p_snapshot, auth.uid(),
          coalesce((select u.email from public.users u where u.id = auth.uid()), ''));
$$;

/*
 * Whether outside sources place the business at the permit's current address:
 * one naming the address (and the unit, if the permit has one), or two kinds of
 * source naming the address. The permit's own words are not an outside source.
 */
create function private.candidate_supported(p_candidate uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with outside as (
    select e.kind, e.names_unit, private.address_unit(p.address) <> '' as has_unit
      from public.business_candidates c
      join public.permits p on p.id = c.permit_id
      join public.candidate_evidence e on e.candidate_id = c.id
     where c.id = p_candidate and e.kind <> 'permit_record' and e.names_address
       and e.checked_address = private.identity_address(p)
  )
  select exists (select 1 from outside where names_unit or not has_unit)
      or (select count(distinct kind) from outside) >= 2;
$$;

-- A corrected address was not the one checked.
create function private.identity_address_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  item record;
begin
  if private.identity_address(old) = private.identity_address(new) then
    return null;
  end if;
  for item in
    update public.business_candidates set status = 'needs_research', updated_at = clock_timestamp()
     where permit_id = new.id and status = 'confirmed'
     returning id, business_id
  loop
    perform private.log_identity('address_changed', item.business_id, item.id, new.id, '',
      jsonb_build_object('from', old.address || ', ' || old.city, 'to', new.address || ', ' || new.city));
  end loop;
  return null;
end $$;

create trigger permits_identity_address after update of address, city on public.permits
  for each row execute function private.identity_address_changed();

-- ------------------------------------------------------------------ Writing

/* Links a business to a permit, creating the business unless one is named. */
create function private.add_business_candidate(p_permit_id uuid, p_business_id uuid, p_values jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  target uuid := p_business_id;
  candidate uuid;
  chosen_role text := coalesce(p_values ->> 'role', 'unknown');
begin
  perform private.require_identity_admin();
  perform 1 from public.permits p where p.id = p_permit_id and p.removed_at is null for share;
  if not found then
    return jsonb_build_object('status', 'removed');
  end if;

  if target is null then
    insert into public.businesses (name, legal_name, other_names, website, created_by)
    values (
      btrim(regexp_replace(p_values ->> 'name', '\s+', ' ', 'g')),
      btrim(coalesce(p_values ->> 'legalName', '')),
      array(select jsonb_array_elements_text(coalesce(p_values -> 'otherNames', '[]'))),
      btrim(coalesce(p_values ->> 'website', '')),
      auth.uid()
    ) returning id into target;
    perform private.log_identity('business_added', target, null, p_permit_id);
  elsif not exists (select 1 from public.businesses b where b.id = target and b.merged_into_id is null) then
    return jsonb_build_object('status', 'stale');
  end if;

  insert into public.business_candidates (permit_id, business_id, role, created_by)
  values (p_permit_id, target, chosen_role, auth.uid())
  on conflict (permit_id, business_id) do nothing
  returning id into candidate;
  if candidate is null then
    return jsonb_build_object('status', 'exists');
  end if;
  perform private.log_identity('candidate_added', target, candidate, p_permit_id, '',
    jsonb_build_object('role', chosen_role));
  return jsonb_build_object('status', 'saved', 'candidateId', candidate);
end $$;

create function private.add_identity_evidence(p_candidate_id uuid, p_values jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  c public.business_candidates;
  p public.permits;
  observed date := (p_values ->> 'observedOn')::date;
begin
  perform private.require_identity_admin();
  select * into c from public.business_candidates x where x.id = p_candidate_id for update;
  if not found then
    return 'stale';
  end if;
  select * into p from public.permits x where x.id = c.permit_id;
  if p.removed_at is not null then
    return 'removed';
  end if;
  -- A day of slack for time zones.
  if observed is null or observed > current_date + 1 then
    raise exception 'The date seen is in the future' using errcode = 'check_violation';
  end if;
  insert into public.candidate_evidence
    (candidate_id, kind, source_url, statement, names_address, names_unit, checked_address, observed_on, added_by)
  values (
    c.id, p_values ->> 'kind', btrim(coalesce(p_values ->> 'sourceUrl', '')),
    btrim(p_values ->> 'statement'),
    coalesce((p_values ->> 'namesAddress')::boolean, false),
    coalesce((p_values ->> 'namesUnit')::boolean, false),
    private.identity_address(p), observed, auth.uid()
  );
  update public.business_candidates set updated_at = clock_timestamp() where id = c.id;
  perform private.log_identity('evidence_added', c.business_id, c.id, c.permit_id);
  return 'saved';
end $$;

create function private.decide_business_candidate(
  p_candidate_id uuid, p_version timestamptz, p_status text, p_role text, p_note text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  c public.business_candidates;
begin
  perform private.require_identity_admin();
  select * into c from public.business_candidates x where x.id = p_candidate_id for update;
  if not found or c.updated_at is distinct from p_version then
    return 'stale';
  end if;
  -- Held so the address can't be corrected between the check and the save.
  perform 1 from public.permits p where p.id = c.permit_id and p.removed_at is null for share;
  if not found then
    return 'removed';
  end if;
  if p_status = 'confirmed' and p_role = 'occupant' and not private.candidate_supported(c.id) then
    return 'unsupported';
  end if;
  update public.business_candidates
     set status = p_status, role = p_role, note = btrim(coalesce(p_note, '')),
         decided_by = auth.uid(), decided_at = clock_timestamp(), updated_at = clock_timestamp()
   where id = c.id;
  perform private.log_identity(p_status, c.business_id, c.id, c.permit_id, btrim(coalesce(p_note, '')),
    jsonb_build_object('role', p_role, 'fromStatus', c.status, 'fromRole', c.role));
  return 'saved';
end $$;

/* Legal name, trade names and website. The name itself is never rewritten. */
create function private.describe_business(p_id uuid, p_version timestamptz, p_values jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  b public.businesses;
begin
  perform private.require_identity_admin();
  select * into b from public.businesses x where x.id = p_id for update;
  if not found or b.updated_at is distinct from p_version then
    return 'stale';
  end if;
  update public.businesses
     set legal_name = btrim(coalesce(p_values ->> 'legalName', '')),
         other_names = array(select jsonb_array_elements_text(coalesce(p_values -> 'otherNames', '[]'))),
         website = btrim(coalesce(p_values ->> 'website', '')),
         updated_at = clock_timestamp()
   where id = b.id;
  perform private.log_identity('described', b.id, null, null, '', jsonb_build_object(
    'legalName', b.legal_name, 'otherNames', to_jsonb(b.other_names), 'website', b.website));
  return 'saved';
end $$;

/*
 * Says two records are one business. Only a pointer changes: candidates,
 * permits, locations and leads stay exactly where they are. Groups stay one
 * level deep, so undoing restores what there was.
 */
create function private.merge_businesses(p_from uuid, p_into uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_identity_admin();
  perform pg_advisory_xact_lock(hashtext('business_merge'));
  if p_from = p_into
     or (select count(*) from public.businesses b
          where b.id in (p_from, p_into) and b.merged_into_id is null) <> 2 then
    return 'stale';
  end if;
  if exists (select 1 from public.businesses b where b.merged_into_id = p_from) then
    return 'has_members';
  end if;
  update public.businesses set merged_into_id = p_into, updated_at = clock_timestamp() where id = p_from;
  perform private.log_identity('merged', p_from, null, null, '', jsonb_build_object('into', p_into));
  return 'saved';
end $$;

create function private.unmerge_business(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  was uuid;
begin
  perform private.require_identity_admin();
  perform pg_advisory_xact_lock(hashtext('business_merge'));
  select merged_into_id into was from public.businesses b where b.id = p_id for update;
  if was is null then
    return 'stale';
  end if;
  update public.businesses set merged_into_id = null, updated_at = clock_timestamp() where id = p_id;
  perform private.log_identity('unmerged', p_id, null, null, '', jsonb_build_object('from', was));
  return 'saved';
end $$;

create function private.mark_businesses_different(p_a uuid, p_b uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_identity_admin();
  if p_a = p_b or (select count(*) from public.businesses b where b.id in (p_a, p_b)) <> 2 then
    return 'stale';
  end if;
  perform private.log_identity('marked_different', p_a, null, null, '', jsonb_build_object('other', p_b));
  return 'saved';
end $$;

-- ------------------------------------------------------------------ Reading

/* What is already known about a permit's location, for suggestions. */
create function private.identity_context(p_permit_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  mine public.permits;
  company text;
begin
  perform private.require_identity_admin();
  select * into mine from public.permits p where p.id = p_permit_id;
  if not found then
    return null;
  end if;
  -- Only the county's company column: the applicant field can hold a person's name.
  select nullif(private.plain_text(r.record ->> 'Contact Company Name'), '') into company
    from public.county_permit_records r
   where r.permit_id = mine.id order by r.seq desc limit 1;

  return jsonb_build_object(
    'address', private.identity_address(mine),
    'hasUnit', private.address_unit(mine.address) <> '',
    'applicantCompany', coalesce(company, ''),
    'applicantAddresses', (
      select count(distinct private.identity_address(p))
        from public.county_permit_records r join public.permits p on p.id = r.permit_id
       where p.removed_at is null and company is not null
         and lower(private.plain_text(r.record ->> 'Contact Company Name')) = lower(company)),
    'leads', coalesce((
      select jsonb_agg(distinct jsonb_build_object('leadId', l.id, 'name', l.business_name, 'permitId', l.main_permit_id))
        from public.leads l
        join public.lead_permits lp on lp.lead_id = l.id
        join public.permits p on p.id = lp.permit_id
       where not private.is_blank(l.business_name) and private.same_location(mine, p)), '[]'),
    'businesses', coalesce((
      select jsonb_agg(distinct jsonb_build_object('businessId', c.business_id))
        from public.business_candidates c join public.permits p on p.id = c.permit_id
       where c.status <> 'rejected' and p.removed_at is null and p.id <> mine.id
         and private.same_location(mine, p)), '[]')
  );
end $$;

/*
 * Two leads at one location under different names that are recorded as one
 * business. The lead duplicate rule compares names, so it can't see these.
 */
create function private.identity_lead_overlaps()
returns table (business_id uuid, first_name text, first_permit uuid, second_name text, second_permit uuid)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.require_identity_admin();
  return query
  with names as (
    select coalesce(b.merged_into_id, b.id) as root, private.business_key(n) as key
      from public.businesses b
     cross join lateral unnest(array[b.name, b.legal_name] || b.other_names) as n
     where not private.is_blank(n)
  ), named as (
    select distinct n.root, l.id, l.business_name, l.main_permit_id, lp.permit_id
      from names n
      join public.leads l on private.business_key(l.business_name) = n.key
      join public.lead_permits lp on lp.lead_id = l.id
  )
  select distinct on (a.root, a.id, z.id)
         a.root, a.business_name, a.main_permit_id, z.business_name, z.main_permit_id
    from named a
    join named z on z.root = a.root and a.id < z.id
    join public.permits pa on pa.id = a.permit_id
    join public.permits pz on pz.id = z.permit_id
   where private.same_location(pa, pz);
end $$;

/* Pairs of businesses (by group) recorded at one physical location. */
create function private.identity_shared_locations() returns table (first_id uuid, second_id uuid)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.require_identity_admin();
  return query
  with held as (
    select coalesce(b.merged_into_id, b.id) as root, c.permit_id
      from public.business_candidates c join public.businesses b on b.id = c.business_id
     where c.status <> 'rejected'
  )
  select distinct a.root, z.root
    from held a
    join held z on a.root < z.root
    join public.permits pa on pa.id = a.permit_id and pa.removed_at is null
    join public.permits pz on pz.id = z.permit_id and pz.removed_at is null
   where private.same_location(pa, pz);
end $$;
create function public.identity_shared_locations() returns table (first_id uuid, second_id uuid)
language sql stable security invoker set search_path = '' as $$
  select * from private.identity_shared_locations();
$$;
revoke execute on function private.identity_shared_locations(), public.identity_shared_locations()
  from public, anon, authenticated;
grant execute on function private.identity_shared_locations(), public.identity_shared_locations()
  to authenticated;

-- ------------------------------------------------------------------ Callable

create function public.add_business_candidate(p_permit_id uuid, p_business_id uuid, p_values jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.add_business_candidate(p_permit_id, p_business_id, p_values);
$$;
create function public.add_identity_evidence(p_candidate_id uuid, p_values jsonb)
returns text language sql security invoker set search_path = '' as $$
  select private.add_identity_evidence(p_candidate_id, p_values);
$$;
create function public.decide_business_candidate(
  p_candidate_id uuid, p_version timestamptz, p_status text, p_role text, p_note text)
returns text language sql security invoker set search_path = '' as $$
  select private.decide_business_candidate(p_candidate_id, p_version, p_status, p_role, p_note);
$$;
create function public.describe_business(p_id uuid, p_version timestamptz, p_values jsonb)
returns text language sql security invoker set search_path = '' as $$
  select private.describe_business(p_id, p_version, p_values);
$$;
create function public.merge_businesses(p_from uuid, p_into uuid)
returns text language sql security invoker set search_path = '' as $$
  select private.merge_businesses(p_from, p_into);
$$;
create function public.unmerge_business(p_id uuid)
returns text language sql security invoker set search_path = '' as $$
  select private.unmerge_business(p_id);
$$;
create function public.mark_businesses_different(p_a uuid, p_b uuid)
returns text language sql security invoker set search_path = '' as $$
  select private.mark_businesses_different(p_a, p_b);
$$;
create function public.identity_context(p_permit_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.identity_context(p_permit_id);
$$;
create function public.identity_lead_overlaps()
returns table (business_id uuid, first_name text, first_permit uuid, second_name text, second_permit uuid)
language sql stable security invoker set search_path = '' as $$
  select * from private.identity_lead_overlaps();
$$;

revoke execute on function
  private.require_identity_admin(), private.identity_address(public.permits),
  private.log_identity(text, uuid, uuid, uuid, text, jsonb), private.candidate_supported(uuid),
  private.identity_address_changed()
from public, anon, authenticated;
revoke execute on function
  private.add_business_candidate(uuid, uuid, jsonb), private.add_identity_evidence(uuid, jsonb),
  private.decide_business_candidate(uuid, timestamptz, text, text, text),
  private.describe_business(uuid, timestamptz, jsonb), private.merge_businesses(uuid, uuid),
  private.unmerge_business(uuid), private.mark_businesses_different(uuid, uuid),
  private.identity_context(uuid), private.identity_lead_overlaps(),
  public.add_business_candidate(uuid, uuid, jsonb), public.add_identity_evidence(uuid, jsonb),
  public.decide_business_candidate(uuid, timestamptz, text, text, text),
  public.describe_business(uuid, timestamptz, jsonb), public.merge_businesses(uuid, uuid),
  public.unmerge_business(uuid), public.mark_businesses_different(uuid, uuid),
  public.identity_context(uuid), public.identity_lead_overlaps()
from public, anon, authenticated;
grant execute on function
  private.add_business_candidate(uuid, uuid, jsonb), private.add_identity_evidence(uuid, jsonb),
  private.decide_business_candidate(uuid, timestamptz, text, text, text),
  private.describe_business(uuid, timestamptz, jsonb), private.merge_businesses(uuid, uuid),
  private.unmerge_business(uuid), private.mark_businesses_different(uuid, uuid),
  private.identity_context(uuid), private.identity_lead_overlaps(),
  public.add_business_candidate(uuid, uuid, jsonb), public.add_identity_evidence(uuid, jsonb),
  public.decide_business_candidate(uuid, timestamptz, text, text, text),
  public.describe_business(uuid, timestamptz, jsonb), public.merge_businesses(uuid, uuid),
  public.unmerge_business(uuid), public.mark_businesses_different(uuid, uuid),
  public.identity_context(uuid), public.identity_lead_overlaps()
to authenticated;
