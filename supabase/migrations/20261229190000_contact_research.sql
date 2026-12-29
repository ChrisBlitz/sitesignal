-- M22: who to contact at a confirmed business, and where each detail was seen.
--
-- Research only. Nothing here verifies a contact, and nothing reads or changes
-- leads' contacts, qualification, delivery or billing. Human verification stays
-- on the lead. No personal value is written to the history, so a person can be
-- erased.

create function private.contact_key(p_kind text, p_value text) returns text
language sql immutable set search_path = '' as $$
  select case when p_kind = 'phone' then
    regexp_replace(
      regexp_replace(
        regexp_replace(lower(btrim(p_value)), '\s*,?\s*(ext\.?|extension|x)\s*[0-9]{1,6}$', ''),
        '[^0-9]', '', 'g'),
      '^1([0-9]{10})$', '\1')
    || coalesce('x' || substring(lower(btrim(p_value)) from '(?:ext\.?|extension|x)\s*([0-9]{1,6})$'), '')
  else regexp_replace(lower(btrim(p_value)), '\s+', ' ', 'g') end;
$$;

create table public.business_contacts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete restrict,
  kind text not null check (kind in ('phone', 'email', 'person')),
  value text not null check (length(value) <= 254),
  job_title text not null default '' check (length(job_title) <= 200),
  role text not null default 'other' check (
    role in ('owner', 'facilities', 'operations', 'property', 'vendor', 'other')
  ),
  -- Whose direct phone or email this is.
  person_id uuid references public.business_contacts (id) on delete restrict,
  -- Set when it belongs to one location only.
  permit_id uuid references public.permits (id) on delete restrict,
  flag text not null default 'none' check (
    flag in ('none', 'needs_review', 'outdated', 'rejected', 'do_not_contact')
  ),
  flag_reason text not null default '' check (length(flag_reason) <= 500),
  erased_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind <> 'person' or person_id is null),
  check (case when erased_at is not null then value = '' and job_title = '' and flag_reason = ''
         else case kind
           when 'email' then value ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
           when 'phone' then private.contact_key('phone', value) ~ '^[0-9]{10}(x[0-9]{1,6})?$'
           else not private.is_blank(value)
         end end),
  check (flag = 'none' or erased_at is not null or not private.is_blank(flag_reason))
);
create unique index business_contacts_once_idx on public.business_contacts
  (business_id, kind, private.contact_key(kind, value), coalesce(permit_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where erased_at is null;
create index business_contacts_person_idx on public.business_contacts (person_id) where person_id is not null;

create table public.contact_sources (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.business_contacts (id) on delete restrict,
  kind text not null check (kind in (
    'business_website', 'public_registry', 'other_public_source', 'phone_call', 'email_reply', 'permit_record'
  )),
  source_url text not null default '' check (
    source_url = '' or (source_url ~* '^https?://[^[:space:]]+$' and length(source_url) <= 2000)
  ),
  names_location boolean not null default false,
  states_title boolean not null default false,
  -- The permit whose location was in mind, and its address at the time.
  permit_id uuid not null references public.permits (id) on delete restrict,
  checked_address text not null,
  observed_on date not null check (observed_on >= date '2000-01-01'),
  added_by uuid,
  added_at timestamptz not null default clock_timestamp(),
  check (kind not in ('business_website', 'public_registry', 'other_public_source') or source_url <> '')
);
create index contact_sources_contact_idx on public.contact_sources (contact_id);

create table public.contact_research (
  business_id uuid primary key references public.businesses (id) on delete restrict,
  status text not null check (status in ('to_research', 'found', 'nothing_found')),
  last_searched_on date,
  recheck_on date,
  note text not null default '' check (length(note) <= 500),
  updated_by uuid,
  updated_at timestamptz not null default now()
);

create table public.contact_events (
  id bigint generated always as identity primary key,
  -- No foreign keys, and no names, numbers or free text.
  business_id uuid not null,
  contact_id uuid,
  kind text not null check (kind in ('added', 'source_added', 'flagged', 'erased', 'searched')),
  detail text not null default '' check (length(detail) <= 40),
  actor_id uuid,
  actor_email text not null default '',
  at timestamptz not null default clock_timestamp()
);
create index contact_events_business_idx on public.contact_events (business_id);

-- ------------------------------------------------------------------ Access

do $$
declare
  target text;
begin
  foreach target in array array['business_contacts', 'contact_sources', 'contact_research', 'contact_events']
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

-- A source is never edited. It is removed only when its contact is erased.
create function private.keep_contact_sources() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and current_setting('sitesignal.erasing', true) = 'on' then
    return old;
  end if;
  raise exception 'A recorded source cannot be changed or removed' using errcode = 'insufficient_privilege';
end $$;
create trigger contact_sources_permanent before update or delete on public.contact_sources
  for each row execute function private.keep_contact_sources();
create trigger contact_sources_no_truncate before truncate on public.contact_sources
  for each statement execute function public.refuse_history_change();
create trigger contact_events_permanent before update or delete on public.contact_events
  for each row execute function public.refuse_history_change();
create trigger contact_events_no_truncate before truncate on public.contact_events
  for each statement execute function public.refuse_history_change();

-- ------------------------------------------------------------------ Helpers

create function private.log_contact(p_kind text, p_business uuid, p_contact uuid, p_detail text default '')
returns void language sql security definer set search_path = '' as $$
  insert into public.contact_events (kind, business_id, contact_id, detail, actor_id, actor_email)
  values (p_kind, p_business, p_contact, p_detail, auth.uid(),
          coalesce((select u.email from public.users u where u.id = auth.uid()), ''));
$$;

/* The record a business is shown under: itself, or the one it was merged into. */
create function private.business_group(p_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(b.merged_into_id, b.id) from public.businesses b where b.id = p_id;
$$;

/* Whether this business is confirmed as occupying or owning the permit's address. */
create function private.confirmed_here(p_permit_id uuid, p_business_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.business_candidates c
     where c.permit_id = p_permit_id and c.status = 'confirmed' and c.role in ('occupant', 'owner')
       and private.business_group(c.business_id) = private.business_group(p_business_id)
  );
$$;

create function private.add_source_row(p_contact uuid, p_permit public.permits, p_values jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  observed date := (p_values ->> 'observedOn')::date;
begin
  -- A day of slack for time zones.
  if observed is null or observed > current_date + 1 then
    raise exception 'The date seen is in the future' using errcode = 'check_violation';
  end if;
  insert into public.contact_sources
    (contact_id, kind, source_url, names_location, states_title, permit_id, checked_address, observed_on, added_by)
  values (
    p_contact, p_values ->> 'sourceKind', btrim(coalesce(p_values ->> 'sourceUrl', '')),
    coalesce((p_values ->> 'namesLocation')::boolean, false),
    coalesce((p_values ->> 'statesTitle')::boolean, false),
    p_permit.id, private.identity_address(p_permit), observed, auth.uid()
  );
end $$;

create function private.mark_found(p_business uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.contact_research (business_id, status, last_searched_on, updated_by)
  values (p_business, 'found', (now() at time zone 'America/New_York')::date, auth.uid())
  on conflict (business_id) do update
    set status = 'found', last_searched_on = excluded.last_searched_on, recheck_on = null,
        updated_by = excluded.updated_by, updated_at = clock_timestamp();
$$;

-- ------------------------------------------------------------------ Writing

/* A new contact always comes with the source it was seen in. */
create function private.add_business_contact(p_permit_id uuid, p_business_id uuid, p_values jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p public.permits;
  contact uuid;
  person uuid := nullif(p_values ->> 'personId', '')::uuid;
  chosen text := p_values ->> 'kind';
begin
  perform private.require_identity_admin();
  select * into p from public.permits x where x.id = p_permit_id and x.removed_at is null for share;
  if not found then
    return jsonb_build_object('status', 'removed');
  end if;
  if not private.confirmed_here(p.id, p_business_id) then
    return jsonb_build_object('status', 'unconfirmed');
  end if;
  if person is not null and not exists (
    select 1 from public.business_contacts c
     where c.id = person and c.kind = 'person' and c.erased_at is null
       and private.business_group(c.business_id) = private.business_group(p_business_id)
  ) then
    return jsonb_build_object('status', 'stale');
  end if;

  insert into public.business_contacts
    (business_id, kind, value, job_title, role, person_id, permit_id, created_by)
  values (
    p_business_id, chosen,
    btrim(regexp_replace(p_values ->> 'value', '\s+', ' ', 'g')),
    case when chosen = 'person' then btrim(coalesce(p_values ->> 'jobTitle', '')) else '' end,
    coalesce(p_values ->> 'role', 'other'),
    person,
    case when coalesce((p_values ->> 'locationOnly')::boolean, false) then p.id end,
    auth.uid()
  )
  on conflict do nothing
  returning id into contact;
  if contact is null then
    return jsonb_build_object('status', 'exists');
  end if;
  perform private.add_source_row(contact, p, p_values);
  perform private.mark_found(p_business_id);
  perform private.log_contact('added', p_business_id, contact, chosen);
  return jsonb_build_object('status', 'saved', 'contactId', contact);
end $$;

create function private.add_contact_source(p_permit_id uuid, p_contact_id uuid, p_values jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p public.permits;
  c public.business_contacts;
begin
  perform private.require_identity_admin();
  select * into c from public.business_contacts x where x.id = p_contact_id for update;
  if not found or c.erased_at is not null then
    return 'stale';
  end if;
  select * into p from public.permits x where x.id = p_permit_id and x.removed_at is null for share;
  if not found then
    return 'removed';
  end if;
  if not private.confirmed_here(p.id, c.business_id) then
    return 'unconfirmed';
  end if;
  perform private.add_source_row(c.id, p, p_values);
  update public.business_contacts set updated_at = clock_timestamp() where id = c.id;
  perform private.mark_found(c.business_id);
  perform private.log_contact('source_added', c.business_id, c.id);
  return 'saved';
end $$;

/* Sets or clears a doubt. New evidence never does this by itself. */
create function private.flag_contact(p_contact_id uuid, p_version timestamptz, p_flag text, p_reason text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  c public.business_contacts;
begin
  perform private.require_identity_admin();
  select * into c from public.business_contacts x where x.id = p_contact_id for update;
  if not found or c.erased_at is not null or c.updated_at is distinct from p_version then
    return 'stale';
  end if;
  if private.is_blank(p_reason) then
    raise exception 'Say why' using errcode = 'check_violation';
  end if;
  update public.business_contacts
     set flag = p_flag, flag_reason = btrim(p_reason), updated_at = clock_timestamp()
   where id = c.id;
  perform private.log_contact('flagged', c.business_id, c.id, p_flag);
  return 'saved';
end $$;

/*
 * Removes personal details for good: the value, title, reason and sources, and
 * for a person their direct phone and email too. That something was erased, and
 * by whom, stays.
 */
create function private.erase_contact(p_contact_id uuid, p_version timestamptz) returns text
language plpgsql security definer set search_path = '' as $$
declare
  c public.business_contacts;
  ids uuid[];
begin
  perform private.require_identity_admin();
  select * into c from public.business_contacts x where x.id = p_contact_id for update;
  if not found or c.erased_at is not null or c.updated_at is distinct from p_version then
    return 'stale';
  end if;
  ids := c.id || array(select d.id from public.business_contacts d where d.person_id = c.id and d.erased_at is null);
  perform set_config('sitesignal.erasing', 'on', true);
  delete from public.contact_sources s where s.contact_id = any (ids);
  perform set_config('sitesignal.erasing', 'off', true);
  update public.business_contacts
     set value = '', job_title = '', flag_reason = '', erased_at = clock_timestamp(), updated_at = clock_timestamp()
   where id = any (ids);
  perform private.log_contact('erased', c.business_id, c.id);
  return 'saved';
end $$;

/* Remembers that someone looked, and when to look again. */
create function private.record_contact_search(
  p_business_id uuid, p_status text, p_recheck_on date, p_note text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'America/New_York')::date;
begin
  perform private.require_identity_admin();
  if not exists (
    select 1 from public.business_candidates c
     where c.status = 'confirmed' and c.role in ('occupant', 'owner')
       and private.business_group(c.business_id) = private.business_group(p_business_id)
  ) then
    return 'unconfirmed';
  end if;
  if p_recheck_on < today then
    raise exception 'The date to look again has passed' using errcode = 'check_violation';
  end if;
  insert into public.contact_research (business_id, status, last_searched_on, recheck_on, note, updated_by)
  values (p_business_id, p_status, today, p_recheck_on, btrim(coalesce(p_note, '')), auth.uid())
  on conflict (business_id) do update
    set status = excluded.status, last_searched_on = excluded.last_searched_on,
        recheck_on = excluded.recheck_on, note = excluded.note,
        updated_by = excluded.updated_by, updated_at = clock_timestamp();
  perform private.log_contact('searched', p_business_id, null, p_status);
  return 'saved';
end $$;

-- ------------------------------------------------------------------ Reading

/*
 * What leads at a permit's location hold, so a recorded contact can show that a
 * person verified it there, or that another business uses the same number.
 */
create function private.contact_context(p_permit_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  mine public.permits;
begin
  perform private.require_identity_admin();
  select * into mine from public.permits p where p.id = p_permit_id;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    -- Every held permit at this location.
    'permits', coalesce((
      select jsonb_agg(p.id) from public.permits p
       where p.id = mine.id or (p.removed_at is null and private.same_location(mine, p))), '[]'),
    'onLeads', coalesce((
      select jsonb_agg(distinct jsonb_build_object(
               'leadId', l.id, 'name', l.business_name, 'permitId', l.main_permit_id,
               'kind', c.type, 'value', c.value, 'state', c.state))
        from public.leads l
        join public.lead_permits lp on lp.lead_id = l.id
        join public.permits p on p.id = lp.permit_id
        join public.lead_contacts c on c.lead_id = l.id
       where btrim(c.value) <> '' and private.same_location(mine, p)), '[]')
  );
end $$;

-- ------------------------------------------------------------------ Callable

create function public.add_business_contact(p_permit_id uuid, p_business_id uuid, p_values jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.add_business_contact(p_permit_id, p_business_id, p_values);
$$;
create function public.add_contact_source(p_permit_id uuid, p_contact_id uuid, p_values jsonb)
returns text language sql security invoker set search_path = '' as $$
  select private.add_contact_source(p_permit_id, p_contact_id, p_values);
$$;
create function public.flag_contact(p_contact_id uuid, p_version timestamptz, p_flag text, p_reason text)
returns text language sql security invoker set search_path = '' as $$
  select private.flag_contact(p_contact_id, p_version, p_flag, p_reason);
$$;
create function public.erase_contact(p_contact_id uuid, p_version timestamptz)
returns text language sql security invoker set search_path = '' as $$
  select private.erase_contact(p_contact_id, p_version);
$$;
create function public.record_contact_search(p_business_id uuid, p_status text, p_recheck_on date, p_note text)
returns text language sql security invoker set search_path = '' as $$
  select private.record_contact_search(p_business_id, p_status, p_recheck_on, p_note);
$$;
create function public.contact_context(p_permit_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.contact_context(p_permit_id);
$$;

revoke execute on function
  private.contact_key(text, text), private.keep_contact_sources(), private.log_contact(text, uuid, uuid, text),
  private.business_group(uuid), private.confirmed_here(uuid, uuid),
  private.add_source_row(uuid, public.permits, jsonb), private.mark_found(uuid)
from public, anon, authenticated;
revoke execute on function
  private.add_business_contact(uuid, uuid, jsonb), private.add_contact_source(uuid, uuid, jsonb),
  private.flag_contact(uuid, timestamptz, text, text), private.erase_contact(uuid, timestamptz),
  private.record_contact_search(uuid, text, date, text), private.contact_context(uuid),
  public.add_business_contact(uuid, uuid, jsonb), public.add_contact_source(uuid, uuid, jsonb),
  public.flag_contact(uuid, timestamptz, text, text), public.erase_contact(uuid, timestamptz),
  public.record_contact_search(uuid, text, date, text), public.contact_context(uuid)
from public, anon, authenticated;
grant execute on function
  private.add_business_contact(uuid, uuid, jsonb), private.add_contact_source(uuid, uuid, jsonb),
  private.flag_contact(uuid, timestamptz, text, text), private.erase_contact(uuid, timestamptz),
  private.record_contact_search(uuid, text, date, text), private.contact_context(uuid),
  public.add_business_contact(uuid, uuid, jsonb), public.add_contact_source(uuid, uuid, jsonb),
  public.flag_contact(uuid, timestamptz, text, text), public.erase_contact(uuid, timestamptz),
  public.record_contact_search(uuid, text, date, text), public.contact_context(uuid)
to authenticated;
