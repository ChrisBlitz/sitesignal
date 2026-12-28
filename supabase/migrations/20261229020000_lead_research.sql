-- M8: lead research and contact verification.
--
-- A lead is one business at one location; one or more permits belong to it.
-- Admins read these tables and write only through the functions below. Who
-- confirmed something, and when, always comes from the database.

-- ---------------------------------------------------------------------- Keys

/* Lower case with single spaces, so near-identical text compares equal. */
create function private.text_key(value text) returns text
language sql immutable set search_path = '' as $$
  select lower(regexp_replace(btrim(coalesce(value, '')), '\s+', ' ', 'g'));
$$;

/* A street address without its suite or unit, for suggesting related records. */
create function private.street_key(address text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(
    regexp_replace(private.text_key(address), '(,|\s)\s*(suite|ste\.?|unit|#|floor|fl\.?)\s*:?\s*[a-z0-9-]*.*$', ''),
    '[.,]+$', ''));
$$;

-- -------------------------------------------------------------------- Tables

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  -- Supplies the lead's number, issue date, project type and address.
  main_permit_id uuid not null references public.permits (id) on delete restrict,
  business_name text not null default '' check (length(business_name) <= 200),
  business_type text check (
    business_type in ('medical_office', 'dental_office', 'professional_office', 'business_center')
  ),
  -- No foreign keys on who: the record must outlive the account.
  address_confirmed_at timestamptz,
  address_confirmed_by uuid,
  ask_for_title text not null default '' check (length(ask_for_title) <= 200),
  reason text not null default '' check (length(reason) <= 2000),
  evidence_source text not null default '' check (
    evidence_source in
      ('', 'permit_record', 'phone_call', 'email_reply', 'business_website', 'other_public_source')
  ),
  evidence_detail text not null default '' check (length(evidence_detail) <= 2000),
  evidence_confirmed_at timestamptz,
  evidence_confirmed_by uuid,
  -- Optional facts: {"key": {"value", "source", "verifiedOn"}}.
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((address_confirmed_at is null) = (address_confirmed_by is null)),
  check (address_confirmed_at is null or btrim(business_name) <> ''),
  check ((evidence_confirmed_at is null) = (evidence_confirmed_by is null)),
  check (
    evidence_confirmed_at is null
    or (btrim(reason) <> '' and evidence_source <> '' and btrim(evidence_detail) <> '')
  )
);
create index leads_name_idx on public.leads (private.text_key(business_name));

create table public.lead_permits (
  -- One lead per permit at most.
  permit_id uuid primary key references public.permits (id) on delete restrict,
  lead_id uuid not null references public.leads (id) on delete cascade,
  added_by uuid,
  added_at timestamptz not null default now(),
  unique (lead_id, permit_id)
);

-- The main permit is always one of the lead's own permits.
alter table public.leads
  add constraint leads_main_permit_belongs
  foreign key (id, main_permit_id) references public.lead_permits (lead_id, permit_id)
  deferrable initially deferred;

create table public.lead_contacts (
  lead_id uuid not null references public.leads (id) on delete cascade,
  type text not null check (type in ('phone', 'email')),
  value text not null default '' check (length(value) <= 254),
  state text not null default 'not_researched' check (
    state in ('not_researched', 'unavailable', 'verified', 'failed')
  ),
  method text check (method in ('phone_call', 'email_reply')),
  checked_at timestamptz,
  checked_by uuid,
  source_url text not null default '' check (
    source_url = '' or (source_url ~* '^https?://[^[:space:]]+$' and length(source_url) <= 2000)
  ),
  primary key (lead_id, type),
  check ((state = 'not_researched') = (checked_at is null)),
  check ((checked_at is null) = (checked_by is null)),
  -- Verified means a call for a phone number and a reply for an email address.
  check (
    case when state = 'verified' then
      method is not distinct from (case type when 'phone' then 'phone_call' else 'email_reply' end)
      and case type
        when 'email' then value ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
        else regexp_replace(
               regexp_replace(value, '\s*,?\s*(ext\.?|extension|x)\s*[0-9]{1,6}$', '', 'i'),
               '[^0-9]', '', 'g') ~ '^1?[0-9]{10}$'
      end
    else method is null end
  )
);

create trigger leads_updated_at before update on public.leads
  for each row execute function public.set_updated_at();

-- ------------------------------------------------------- What a change undoes
/*
 * A confirmation belongs to the facts it was made about. When those change, a
 * confirmation carried over from before is cleared; one made in the same write
 * has a new timestamp and stays.
 */
create function private.clear_stale_confirmations() returns trigger
language plpgsql set search_path = '' as $$
declare
  renamed boolean := private.text_key(old.business_name) <> ''
    and private.text_key(old.business_name) <> private.text_key(new.business_name);
begin
  if renamed and new.address_confirmed_at is not distinct from old.address_confirmed_at then
    new.address_confirmed_at := null;
    new.address_confirmed_by := null;
  end if;
  if (renamed
      or new.reason is distinct from old.reason
      or new.evidence_source is distinct from old.evidence_source
      or new.evidence_detail is distinct from old.evidence_detail)
     and new.evidence_confirmed_at is not distinct from old.evidence_confirmed_at
  then
    new.evidence_confirmed_at := null;
    new.evidence_confirmed_by := null;
  end if;
  return new;
end $$;

create trigger leads_clear_stale before update on public.leads
  for each row execute function private.clear_stale_confirmations();

create function private.forget_contact_checks(p_lead_id uuid, p_verified_only boolean) returns void
language sql set search_path = '' as $$
  update public.lead_contacts
     set state = 'not_researched', method = null, checked_at = null, checked_by = null
   where lead_id = p_lead_id
     and state <> 'not_researched'
     and (not p_verified_only or state = 'verified');
$$;

/* A different business name means no contact is known to be this business's. */
create function private.rename_forgets_contacts() returns trigger
language plpgsql set search_path = '' as $$
begin
  if private.text_key(old.business_name) <> ''
     and private.text_key(old.business_name) <> private.text_key(new.business_name)
  then
    perform private.forget_contact_checks(new.id, false);
  end if;
  return null;
end $$;

create trigger leads_rename_forgets after update of business_name on public.leads
  for each row execute function private.rename_forgets_contacts();

create function private.clear_stale_contact() returns trigger
language plpgsql set search_path = '' as $$
begin
  if btrim(new.value) is distinct from btrim(old.value)
     and new.checked_at is not distinct from old.checked_at
  then
    new.state := 'not_researched';
    new.method := null;
    new.checked_at := null;
    new.checked_by := null;
  end if;
  return new;
end $$;

create trigger lead_contacts_clear_stale before update on public.lead_contacts
  for each row execute function private.clear_stale_contact();

/* Correcting a researched permit undoes what was confirmed against the old facts. */
create function private.correction_clears_research() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  affected uuid;
  moved boolean := private.text_key(old.address) <> private.text_key(new.address)
    or private.text_key(old.city) <> private.text_key(new.city);
  rescoped boolean := old.description is distinct from new.description
    or old.project_type is distinct from new.project_type;
begin
  select lp.lead_id into affected from public.lead_permits lp where lp.permit_id = new.id;
  if affected is null or not (moved or rescoped) then
    return null;
  end if;

  update public.leads l set
    address_confirmed_at = case when moved then null else l.address_confirmed_at end,
    address_confirmed_by = case when moved then null else l.address_confirmed_by end,
    evidence_confirmed_at =
      case when rescoped and l.evidence_source = 'permit_record' then null else l.evidence_confirmed_at end,
    evidence_confirmed_by =
      case when rescoped and l.evidence_source = 'permit_record' then null else l.evidence_confirmed_by end
  where l.id = affected;

  if moved then
    perform private.forget_contact_checks(affected, true);
  end if;
  return null;
end $$;

create trigger permits_correction_clears_research after update on public.permits
  for each row execute function private.correction_clears_research();

-- ------------------------------------------------------------------- Access

alter table public.leads enable row level security;
alter table public.lead_permits enable row level security;
alter table public.lead_contacts enable row level security;
revoke all on public.leads, public.lead_permits, public.lead_contacts from anon, authenticated;
grant select on public.leads, public.lead_permits, public.lead_contacts to authenticated;

do $$
declare
  target text;
begin
  foreach target in array array['leads', 'lead_permits', 'lead_contacts'] loop
    execute format(
      'create policy "admins read" on public.%I for select to authenticated '
      'using ((select private.is_admin()))', target);
    execute format(
      'create policy "live session only" on public.%I as restrictive for all to authenticated '
      'using ((select private.session_is_live())) with check ((select private.session_is_live()))',
      target);
  end loop;
end $$;

-- ------------------------------------------------------------------- Saving
/*
 * Saves a draft. The first save creates the lead and locks its permit.
 * p_version is the lead's updated_at as the caller last saw it, or null when
 * there was no lead. Returns {"status", "leadId"} where status is
 * saved, stale, locked or duplicate.
 *
 * Confirmations are "now" (made in this save), "keep" (unchanged) or "none".
 */
create function private.save_research(p_permit_id uuid, p_version timestamptz, p_values jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  permit public.permits;
  lead public.leads;
  target_lead uuid;
  main_address text;
  name text := regexp_replace(btrim(coalesce(p_values ->> 'businessName', '')), '\s+', ' ', 'g');
  address_step text := coalesce(p_values ->> 'addressConfirmation', 'none');
  evidence_step text := coalesce(p_values ->> 'evidenceConfirmation', 'none');
  other uuid;
  item record;
  contact jsonb;
  next_details jsonb := '{}';
  detail_value text;
  detail_source text;
  was jsonb;
  contact_type text;
  contact_state text;
begin
  if not private.is_admin() then
    raise exception 'Only admins can research leads' using errcode = 'insufficient_privilege';
  end if;

  -- Holds off a second first save, a correction and a removal until we finish.
  select * into permit from public.permits p where p.id = p_permit_id for update;
  if not found or permit.removed_at is not null or permit.research_status not in ('new', 'in_research') then
    return jsonb_build_object('status', 'locked');
  end if;

  select l.* into lead from public.leads l
    join public.lead_permits lp on lp.lead_id = l.id
   where lp.permit_id = p_permit_id
     for update of l;
  if lead.id is distinct from null and lead.updated_at is distinct from p_version then
    return jsonb_build_object('status', 'stale', 'leadId', lead.id);
  end if;
  if lead.id is null and p_version is not null then
    return jsonb_build_object('status', 'stale');
  end if;

  -- One lead per business per location.
  if name <> '' then
    select p.address || '|' || p.city into main_address
      from public.permits p where p.id = coalesce(lead.main_permit_id, p_permit_id);
    perform pg_advisory_xact_lock(
      hashtextextended(private.text_key(name) || '|' || private.text_key(main_address), 0));
    select l.id into other
      from public.leads l join public.permits p on p.id = l.main_permit_id
     where l.id is distinct from lead.id
       and private.text_key(l.business_name) = private.text_key(name)
       and private.text_key(p.address || '|' || p.city) = private.text_key(main_address)
     limit 1;
    if other is not null then
      return jsonb_build_object('status', 'duplicate', 'leadId', other);
    end if;
  end if;

  -- Optional details. A date is recorded for anything called verified.
  for item in select key, value from jsonb_each(coalesce(p_values -> 'details', '{}')) loop
    if item.key not in ('decisionMaker', 'directContact', 'squareFootage', 'openingWindow',
                        'builderOrManager', 'projectCost') then
      raise exception 'Unknown detail' using errcode = 'check_violation';
    end if;
    detail_value := btrim(coalesce(item.value ->> 'value', ''));
    continue when detail_value = '';
    detail_source := case when item.key = 'openingWindow' then 'estimate'
                          else coalesce(item.value ->> 'source', '') end;
    if detail_source not in ('verified', 'permit', 'estimate') or length(detail_value) > 200 then
      raise exception 'Check the optional details' using errcode = 'check_violation';
    end if;
    was := lead.details -> item.key;
    -- What was verified about another business no longer is.
    if detail_source = 'verified' and lead.id is not null
       and private.text_key(lead.business_name) <> ''
       and private.text_key(lead.business_name) <> private.text_key(name)
       and was ->> 'value' = detail_value and was ->> 'source' = 'verified' then
      detail_source := 'estimate';
    end if;
    next_details := next_details || jsonb_build_object(item.key,
      jsonb_build_object('value', detail_value, 'source', detail_source) ||
      case when detail_source = 'verified' then jsonb_build_object('verifiedOn',
        case when was ->> 'value' = detail_value and was ->> 'source' = 'verified'
             then was ->> 'verifiedOn'
             else (now() at time zone 'America/New_York')::date::text end)
      else '{}'::jsonb end);
  end loop;

  if lead.id is null then
    target_lead := gen_random_uuid();
    insert into public.leads (
      id, main_permit_id, business_name, business_type, address_confirmed_at, address_confirmed_by,
      ask_for_title, reason, evidence_source, evidence_detail,
      evidence_confirmed_at, evidence_confirmed_by, details, created_by
    ) values (
      target_lead, p_permit_id, name, nullif(p_values ->> 'businessType', ''),
      case when address_step = 'now' then now() end, case when address_step = 'now' then caller end,
      btrim(coalesce(p_values ->> 'askForTitle', '')), btrim(coalesce(p_values ->> 'reason', '')),
      coalesce(p_values ->> 'evidenceSource', ''), btrim(coalesce(p_values ->> 'evidenceDetail', '')),
      case when evidence_step = 'now' then now() end, case when evidence_step = 'now' then caller end,
      next_details, caller
    );
    insert into public.lead_permits (permit_id, lead_id, added_by) values (p_permit_id, target_lead, caller);
  else
    target_lead := lead.id;
    update public.leads l set
      business_name = name,
      business_type = nullif(p_values ->> 'businessType', ''),
      address_confirmed_at = case address_step
        when 'now' then now() when 'keep' then l.address_confirmed_at end,
      address_confirmed_by = case address_step
        when 'now' then caller when 'keep' then l.address_confirmed_by end,
      ask_for_title = btrim(coalesce(p_values ->> 'askForTitle', '')),
      reason = btrim(coalesce(p_values ->> 'reason', '')),
      evidence_source = coalesce(p_values ->> 'evidenceSource', ''),
      evidence_detail = btrim(coalesce(p_values ->> 'evidenceDetail', '')),
      evidence_confirmed_at = case evidence_step
        when 'now' then now() when 'keep' then l.evidence_confirmed_at end,
      evidence_confirmed_by = case evidence_step
        when 'now' then caller when 'keep' then l.evidence_confirmed_by end,
      details = next_details
    where l.id = target_lead;
  end if;

  foreach contact_type in array array['phone', 'email'] loop
    contact := coalesce(p_values -> 'contacts' -> contact_type, '{}');
    insert into public.lead_contacts (lead_id, type) values (target_lead, contact_type)
      on conflict do nothing;
    update public.lead_contacts c set
      value = btrim(coalesce(contact ->> 'value', '')),
      source_url = btrim(coalesce(contact ->> 'sourceUrl', ''))
    where c.lead_id = target_lead and c.type = contact_type;

    if contact ->> 'confirmation' = 'now' then
      contact_state := coalesce(contact ->> 'state', 'not_researched');
      if contact_state = 'verified' and name = '' then
        raise exception 'Name the business before verifying a contact' using errcode = 'check_violation';
      end if;
      update public.lead_contacts c set
        state = contact_state,
        method = case when contact_state = 'verified'
                      then case contact_type when 'phone' then 'phone_call' else 'email_reply' end end,
        checked_at = case when contact_state <> 'not_researched' then clock_timestamp() end,
        checked_by = case when contact_state <> 'not_researched' then caller end
      where c.lead_id = target_lead and c.type = contact_type;
    end if;
  end loop;

  update public.permits set research_status = 'in_research'
   where id = p_permit_id and research_status = 'new';

  return jsonb_build_object('status', 'saved', 'leadId', target_lead);
end $$;

-- ----------------------------------------------------------------- Grouping

/* Locks the lead and reports whether the caller saw its latest version. */
create function private.claim_lead(p_lead_id uuid, p_version timestamptz) returns public.leads
language plpgsql security definer set search_path = '' as $$
declare
  lead public.leads;
begin
  if not private.is_admin() then
    raise exception 'Only admins can research leads' using errcode = 'insufficient_privilege';
  end if;
  select * into lead from public.leads l where l.id = p_lead_id and l.updated_at = p_version for update;
  return lead;
end $$;

/* Puts a permit that has no lead under this one. */
create function private.attach_permit(p_lead_id uuid, p_version timestamptz, p_permit_id uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  lead public.leads := private.claim_lead(p_lead_id, p_version);
  permit public.permits;
begin
  if lead.id is null then
    return 'stale';
  end if;
  select * into permit from public.permits p where p.id = p_permit_id for update;
  if not found or permit.removed_at is not null or permit.research_status not in ('new', 'in_research')
     or exists (select 1 from public.lead_permits lp where lp.permit_id = p_permit_id) then
    return 'locked';
  end if;

  insert into public.lead_permits (permit_id, lead_id, added_by)
  values (p_permit_id, p_lead_id, auth.uid());
  update public.permits set research_status = 'in_research'
   where id = p_permit_id and research_status = 'new';
  update public.leads set updated_at = now() where id = p_lead_id;
  return 'saved';
end $$;

/* Takes a permit out of a lead. It stays locked and returns to the queue. */
create function private.detach_permit(p_lead_id uuid, p_version timestamptz, p_permit_id uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  lead public.leads := private.claim_lead(p_lead_id, p_version);
begin
  if lead.id is null then
    return 'stale';
  end if;
  if lead.main_permit_id = p_permit_id then
    return 'main';
  end if;
  delete from public.lead_permits where lead_id = p_lead_id and permit_id = p_permit_id;
  update public.leads set updated_at = now() where id = p_lead_id;
  return 'saved';
end $$;

/* Chooses which of the lead's permits supplies its facts. */
create function private.set_main_permit(p_lead_id uuid, p_version timestamptz, p_permit_id uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  lead public.leads := private.claim_lead(p_lead_id, p_version);
  moved boolean;
begin
  if lead.id is null then
    return 'stale';
  end if;
  if not exists (
    select 1 from public.lead_permits lp where lp.lead_id = p_lead_id and lp.permit_id = p_permit_id
  ) then
    return 'locked';
  end if;

  select private.text_key(a.address || '|' || a.city) <> private.text_key(b.address || '|' || b.city)
    into moved
    from public.permits a, public.permits b
   where a.id = lead.main_permit_id and b.id = p_permit_id;

  update public.leads l set
    main_permit_id = p_permit_id,
    address_confirmed_at = case when moved then null else l.address_confirmed_at end,
    address_confirmed_by = case when moved then null else l.address_confirmed_by end
  where l.id = p_lead_id;
  if moved then
    perform private.forget_contact_checks(p_lead_id, true);
  end if;
  return 'saved';
end $$;

-- -------------------------------------------------------------- Suggestions

/* Leads that may be the same business as one at this permit: same street or name. */
create function public.similar_leads(p_permit_id uuid)
returns table (lead_id uuid, business_name text, address text, city text)
language sql stable security invoker set search_path = '' as $$
  select l.id, l.business_name, p.address, p.city
    from public.permits here
    join public.leads l on true
    join public.permits p on p.id = l.main_permit_id
   where here.id = p_permit_id
     and not exists (
       select 1 from public.lead_permits own where own.permit_id = here.id and own.lead_id = l.id)
     and (
       private.street_key(p.address) = private.street_key(here.address)
         and private.text_key(p.city) = private.text_key(here.city)
       or exists (
         select 1 from public.lead_permits lp join public.leads mine on mine.id = lp.lead_id
          where lp.permit_id = here.id and private.text_key(mine.business_name) <> ''
            and private.text_key(mine.business_name) = private.text_key(l.business_name))
     )
   order by l.business_name, l.id
   limit 10;
$$;

/* Permits with no lead at the same street as this one. */
create function public.permits_nearby(p_permit_id uuid)
returns table (permit_id uuid, permit_number text, address text, city text)
language sql stable security invoker set search_path = '' as $$
  select p.id, p.permit_number, p.address, p.city
    from public.permits here
    join public.permits p
      on p.id <> here.id
     and private.street_key(p.address) = private.street_key(here.address)
     and private.text_key(p.city) = private.text_key(here.city)
   where here.id = p_permit_id
     and p.removed_at is null and p.research_status in ('new', 'in_research')
     and not exists (select 1 from public.lead_permits lp where lp.permit_id = p.id)
   order by p.issue_date desc, p.permit_number
   limit 10;
$$;

-- ----------------------------------------------------------------- Wrappers

create function public.save_research(p_permit_id uuid, p_version timestamptz, p_values jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.save_research(p_permit_id, p_version, p_values);
$$;
create function public.attach_permit(p_lead_id uuid, p_version timestamptz, p_permit_id uuid)
returns text language sql security invoker set search_path = '' as $$
  select private.attach_permit(p_lead_id, p_version, p_permit_id);
$$;
create function public.detach_permit(p_lead_id uuid, p_version timestamptz, p_permit_id uuid)
returns text language sql security invoker set search_path = '' as $$
  select private.detach_permit(p_lead_id, p_version, p_permit_id);
$$;
create function public.set_main_permit(p_lead_id uuid, p_version timestamptz, p_permit_id uuid)
returns text language sql security invoker set search_path = '' as $$
  select private.set_main_permit(p_lead_id, p_version, p_permit_id);
$$;

revoke execute on function
  private.text_key(text), private.street_key(text),
  private.clear_stale_confirmations(), private.forget_contact_checks(uuid, boolean),
  private.rename_forgets_contacts(), private.clear_stale_contact(),
  private.correction_clears_research(), private.claim_lead(uuid, timestamptz),
  private.save_research(uuid, timestamptz, jsonb),
  private.attach_permit(uuid, timestamptz, uuid),
  private.detach_permit(uuid, timestamptz, uuid),
  private.set_main_permit(uuid, timestamptz, uuid),
  public.save_research(uuid, timestamptz, jsonb),
  public.attach_permit(uuid, timestamptz, uuid),
  public.detach_permit(uuid, timestamptz, uuid),
  public.set_main_permit(uuid, timestamptz, uuid),
  public.similar_leads(uuid), public.permits_nearby(uuid)
from public, anon;

grant execute on function
  private.text_key(text), private.street_key(text),
  private.save_research(uuid, timestamptz, jsonb),
  private.attach_permit(uuid, timestamptz, uuid),
  private.detach_permit(uuid, timestamptz, uuid),
  private.set_main_permit(uuid, timestamptz, uuid),
  public.save_research(uuid, timestamptz, jsonb),
  public.attach_permit(uuid, timestamptz, uuid),
  public.detach_permit(uuid, timestamptz, uuid),
  public.set_main_permit(uuid, timestamptz, uuid),
  public.similar_leads(uuid), public.permits_nearby(uuid)
to authenticated;

-- The index on text_key and the triggers run as whoever writes.
grant usage on schema private to service_role;
grant execute on function
  private.text_key(text), private.forget_contact_checks(uuid, boolean)
to service_role;
