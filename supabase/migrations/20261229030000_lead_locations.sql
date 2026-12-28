-- M8 completion: one lead per business per physical location, whole-word
-- address matching, and confirmations that can't be dated in the future.
--
-- Nothing here changes or deletes existing rows. Leads that already duplicate
-- each other stay as they are and are reported as conflicts.

-- ------------------------------------------------------------------ Addresses

/*
 * An address as whole words, with the usual ways of writing the same thing made
 * one: "Suite 200", "Ste. 200", "Unit 200" and "#200"; "Court" and "Ct";
 * "North" and "N"; "2nd Floor" and "Floor 2".
 */
create function private.address_words(value text) returns text
language sql immutable set search_path = '' as $$
  with cleaned as (
    select regexp_replace(
             regexp_replace(
               regexp_replace(
                 replace(regexp_replace(lower(coalesce(value, '')), '[''’.]', '', 'g'), '#', ' # '),
                 '[^a-z0-9#-]+', ' ', 'g'),
               '\m(suite|ste|unit|apt|floor|flr|fl|building|bldg)([0-9])', '\1 \2', 'g'),
             '(^| )-+|-+( |$)', ' ', 'g') as text
  ), mapped as (
    select coalesce(string_agg(
      case word
        when 'street' then 'st' when 'road' then 'rd' when 'drive' then 'dr'
        when 'court' then 'ct' when 'lane' then 'ln' when 'boulevard' then 'blvd'
        when 'avenue' then 'ave' when 'av' then 'ave' when 'circle' then 'cir'
        when 'place' then 'pl' when 'terrace' then 'ter' when 'terr' then 'ter'
        when 'parkway' then 'pkwy' when 'pky' then 'pkwy' when 'highway' then 'hwy'
        when 'square' then 'sq' when 'plaza' then 'plz' when 'trail' then 'trl'
        when 'turnpike' then 'tpke' when 'center' then 'ctr' when 'centre' then 'ctr'
        when 'crossing' then 'xing' when 'mountain' then 'mtn' when 'mount' then 'mt'
        when 'fort' then 'ft'
        when 'north' then 'n' when 'south' then 's' when 'east' then 'e' when 'west' then 'w'
        when 'northeast' then 'ne' when 'northwest' then 'nw'
        when 'southeast' then 'se' when 'southwest' then 'sw'
        when 'first' then '1st' when 'second' then '2nd' when 'third' then '3rd'
        when 'fourth' then '4th' when 'fifth' then '5th' when 'sixth' then '6th'
        when 'seventh' then '7th' when 'eighth' then '8th' when 'ninth' then '9th'
        when 'tenth' then '10th'
        when 'ste' then 'suite' when 'unit' then 'suite' when 'apt' then 'suite'
        when 'apartment' then 'suite' when '#' then 'suite'
        when 'flr' then 'floor' when 'fl' then 'floor'
        when 'bldg' then 'building'
        else word
      end, ' ' order by position), '') as text
    from cleaned, unnest(regexp_split_to_array(btrim(cleaned.text), '\s+'))
      with ordinality as words (word, position)
  )
  select regexp_replace(
           regexp_replace(mapped.text, '\msuite( suite)+\M', 'suite', 'g'),
           '\m([0-9]+)(st|nd|rd|th) floor\M', 'floor \1', 'g')
    from mapped;
$$;

/* Which suite, floor or building, or '' when the address doesn't say. */
create function private.address_unit(value text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(string_agg(found[1] || ' ' || replace(found[2], '-', ''), ' ' order by found[1], found[2]), '')
    from regexp_matches(
      private.address_words(value),
      '\m(suite|floor|building) ([0-9]+-[0-9]+|[0-9]+(?:-?[a-z])?|[a-z](?:-?[0-9]+)?)\M',
      'g') as found;
$$;

/* The street address without its unit, state or ZIP code. */
create function private.address_street(value text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(
    regexp_replace(
      regexp_replace(
        private.address_words(value),
        '\m(suite|floor|building) ([0-9]+-[0-9]+|[0-9]+(?:-?[a-z])?|[a-z](?:-?[0-9]+)?)\M', ' ', 'g'),
      '( (va|virginia) [0-9]{5}(-[0-9]{4})?| va) *$', ''),
    '\s+', ' ', 'g'));
$$;

/* A business name for telling whether two leads are the same business. */
create function private.business_key(value text) returns text
language sql immutable set search_path = '' as $$
  with plain as (
    select btrim(regexp_replace(regexp_replace(
      replace(regexp_replace(private.text_key(value), '[''’.]', '', 'g'), '&', ' and '),
      '[^[:alnum:]]+', ' ', 'g'), '\s+', ' ', 'g')) as text
  )
  select coalesce(
    nullif(regexp_replace(plain.text, '( (llc|pllc|inc|incorporated|ltd|llp|pc))+$', ''), ''),
    private.text_key(value))
  from plain;
$$;

create index leads_business_idx on public.leads (private.business_key(business_name));

/* The street, also dropping a town that was typed into the address again. */
create function private.street_in_town(address text, city text) returns text
language sql immutable set search_path = '' as $$
  select private.address_street(
    case when strpos(lower(address), ', ' || lower(btrim(city))) > 0
         then left(address, strpos(lower(address), ', ' || lower(btrim(city))) - 1)
         else address end);
$$;

/* The same building: county, city and street address. */
create function private.same_building(a public.permits, b public.permits) returns boolean
language sql immutable set search_path = '' as $$
  select a.county_id = b.county_id
     and private.address_words(a.city) = private.address_words(b.city)
     and private.street_in_town(a.address, a.city) = private.street_in_town(b.address, b.city);
$$;

/*
 * The same physical location: the same building and the same unit. An address
 * that names no unit can't be told apart from one that does.
 */
create function private.same_location(a public.permits, b public.permits) returns boolean
language sql immutable set search_path = '' as $$
  select private.same_building(a, b)
     and (private.address_unit(a.address) = private.address_unit(b.address)
          or private.address_unit(a.address) = ''
          or private.address_unit(b.address) = '');
$$;

-- ----------------------------------------------------------------- Duplicates

/*
 * The one definition of a duplicate, used by every check below: another lead for
 * the same business with any permit at the location of any of these permits.
 */
create function private.conflicting_leads(p_name text, p_permits uuid[], p_except uuid)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct l.id
    from public.leads l
    join public.lead_permits lp on lp.lead_id = l.id
    join public.permits theirs on theirs.id = lp.permit_id
    join public.permits ours on ours.id = any (p_permits)
   where private.business_key(p_name) <> ''
     and private.business_key(l.business_name) = private.business_key(p_name)
     and l.id is distinct from p_except
     and private.same_location(ours, theirs);
$$;

create function private.lead_permit_ids(p_lead_id uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(lp.permit_id), '{}') from public.lead_permits lp where lp.lead_id = p_lead_id;
$$;

/* Makes two writers of the same business name take turns. */
create function private.lock_business(p_name text) returns void
language sql volatile set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended(private.business_key(p_name), 0));
$$;

/*
 * Whether this lead must not be qualified: another lead for the same business
 * and location is already qualified, or was started first. The older lead stays
 * usable, so a conflict never blocks both.
 */
create function private.is_duplicate_lead(p_lead_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.leads mine
     cross join lateral private.conflicting_leads(
             mine.business_name, private.lead_permit_ids(mine.id), mine.id) as found (id)
      join public.leads other on other.id = found.id
     where mine.id = p_lead_id
       and (
         (other.created_at, other.id) < (mine.created_at, mine.id)
         or exists (
           select 1 from public.lead_permits lp join public.permits p on p.id = lp.permit_id
            where lp.lead_id = other.id and p.research_status = 'qualified')
       )
  );
$$;

/*
 * The database refuses to create a duplicate, whoever writes. A permit
 * correction is never refused: the leads it brings together are reported by
 * lead_conflicts and held back from qualification.
 */
create function private.refuse_duplicate_permit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  name text;
begin
  select l.business_name into name from public.leads l where l.id = new.lead_id;
  perform private.lock_business(name);
  if exists (select 1 from private.conflicting_leads(name, array[new.permit_id], new.lead_id)) then
    raise exception 'duplicate_lead' using errcode = 'unique_violation';
  end if;
  return null;
end $$;

create trigger lead_permits_refuse_duplicate after insert or update on public.lead_permits
  for each row execute function private.refuse_duplicate_permit();

create function private.refuse_duplicate_lead() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  checked uuid[];
begin
  if private.business_key(old.business_name) <> private.business_key(new.business_name) then
    checked := private.lead_permit_ids(new.id);
  elsif old.main_permit_id <> new.main_permit_id then
    checked := array[new.main_permit_id];
  else
    return null;
  end if;
  perform private.lock_business(new.business_name);
  if exists (select 1 from private.conflicting_leads(new.business_name, checked, new.id)) then
    raise exception 'duplicate_lead' using errcode = 'unique_violation';
  end if;
  return null;
end $$;

create trigger leads_refuse_duplicate after update of business_name, main_permit_id on public.leads
  for each row execute function private.refuse_duplicate_lead();

/* A guard only: nothing in this release can set a permit to qualified. */
create function private.refuse_duplicate_qualification() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.research_status = 'qualified' and exists (
    select 1 from public.lead_permits lp
     where lp.permit_id = new.id and private.is_duplicate_lead(lp.lead_id)
  ) then
    raise exception 'duplicate_lead' using errcode = 'unique_violation';
  end if;
  return new;
end $$;

create trigger permits_refuse_duplicate_qualification
  before update of research_status on public.permits
  for each row execute function private.refuse_duplicate_qualification();

/* The leads that duplicate the one this permit belongs to. Admins only. */
create function private.lead_conflicts(p_permit_id uuid)
returns table (lead_id uuid, business_name text, permit_id uuid, address text, city text, blocks boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  mine uuid;
  name text;
begin
  if not private.is_admin() then
    raise exception 'Only admins can research leads' using errcode = 'insufficient_privilege';
  end if;
  select l.id, l.business_name into mine, name
    from public.lead_permits lp join public.leads l on l.id = lp.lead_id
   where lp.permit_id = p_permit_id;
  if mine is null then
    return;
  end if;
  return query
    select l.id, l.business_name, p.id, p.address, p.city, private.is_duplicate_lead(mine)
      from private.conflicting_leads(name, private.lead_permit_ids(mine), mine) as found (id)
      join public.leads l on l.id = found.id
      join public.permits p on p.id = l.main_permit_id
     order by l.created_at, l.id;
end $$;

create function public.lead_conflicts(p_permit_id uuid)
returns table (lead_id uuid, business_name text, permit_id uuid, address text, city text, blocks boolean)
language sql stable security invoker set search_path = '' as $$
  select * from private.lead_conflicts(p_permit_id);
$$;

-- --------------------------------------------- Saving and grouping, rechecked

/* As before, except that duplicates use the rule above and only a new name is checked. */
create or replace function private.save_research(p_permit_id uuid, p_version timestamptz, p_values jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  permit public.permits;
  lead public.leads;
  target_lead uuid;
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

  -- One lead per business per location. An unchanged name is not rechecked, so
  -- a lead that a permit correction brought into conflict can still be edited.
  if name <> '' and (lead.id is null
      or private.business_key(lead.business_name) <> private.business_key(name)) then
    perform private.lock_business(name);
    select found.id into other
      from private.conflicting_leads(
        name,
        case when lead.id is null then array[p_permit_id] else private.lead_permit_ids(lead.id) end,
        lead.id) as found (id)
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

/* Puts a permit that has no lead under this one. */
create or replace function private.attach_permit(p_lead_id uuid, p_version timestamptz, p_permit_id uuid)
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
  perform private.lock_business(lead.business_name);
  if exists (select 1 from private.conflicting_leads(lead.business_name, array[p_permit_id], p_lead_id)) then
    return 'duplicate';
  end if;

  insert into public.lead_permits (permit_id, lead_id, added_by)
  values (p_permit_id, p_lead_id, auth.uid());
  update public.permits set research_status = 'in_research'
   where id = p_permit_id and research_status = 'new';
  update public.leads set updated_at = now() where id = p_lead_id;
  return 'saved';
end $$;

/* Chooses which of the lead's permits supplies its facts. */
create or replace function private.set_main_permit(p_lead_id uuid, p_version timestamptz, p_permit_id uuid)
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
  if lead.main_permit_id = p_permit_id then
    return 'saved';
  end if;
  perform private.lock_business(lead.business_name);
  if exists (select 1 from private.conflicting_leads(lead.business_name, array[p_permit_id], p_lead_id)) then
    return 'duplicate';
  end if;

  select not (private.same_building(a, b)
              and private.address_unit(a.address) = private.address_unit(b.address))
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

/* Leads with a permit in this building, or for the same business. */
create or replace function public.similar_leads(p_permit_id uuid)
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
       exists (
         select 1 from public.lead_permits theirs join public.permits t on t.id = theirs.permit_id
          where theirs.lead_id = l.id and private.same_building(here, t))
       or exists (
         select 1 from public.lead_permits lp join public.leads mine on mine.id = lp.lead_id
          where lp.permit_id = here.id and private.business_key(mine.business_name) <> ''
            and private.business_key(mine.business_name) = private.business_key(l.business_name))
     )
   order by l.business_name, l.id
   limit 10;
$$;

/* Permits with no lead in the same building as this one. */
create or replace function public.permits_nearby(p_permit_id uuid)
returns table (permit_id uuid, permit_number text, address text, city text)
language sql stable security invoker set search_path = '' as $$
  select p.id, p.permit_number, p.address, p.city
    from public.permits here
    join public.permits p on p.id <> here.id and private.same_building(here, p)
   where here.id = p_permit_id
     and p.removed_at is null and p.research_status in ('new', 'in_research')
     and not exists (select 1 from public.lead_permits lp where lp.permit_id = p.id)
   order by p.issue_date desc, p.permit_number
   limit 10;
$$;

drop function private.street_key(text);

-- ------------------------------------------------------------- Confirmations
/*
 * No confirmation may be dated in the future, and evidence can't be confirmed
 * before there is a business for it to be about. Only values being written are
 * checked, so existing rows never block an unrelated change.
 */
create function private.guard_lead_confirmations() returns trigger
language plpgsql set search_path = '' as $$
declare
  previous public.leads;
  detail record;
  today date := (clock_timestamp() at time zone 'America/New_York')::date;
  day text;
begin
  if tg_op = 'UPDATE' then
    previous := old;
  end if;

  if (new.address_confirmed_at is distinct from previous.address_confirmed_at
        and new.address_confirmed_at > clock_timestamp())
     or (new.evidence_confirmed_at is distinct from previous.evidence_confirmed_at
        and new.evidence_confirmed_at > clock_timestamp()) then
    raise exception 'A confirmation cannot be dated in the future' using errcode = 'check_violation';
  end if;

  if new.evidence_confirmed_at is not null and btrim(new.business_name) = ''
     and (new.evidence_confirmed_at is distinct from previous.evidence_confirmed_at
          or new.business_name is distinct from previous.business_name) then
    raise exception 'Name the business before confirming evidence' using errcode = 'check_violation';
  end if;

  if new.details is distinct from previous.details then
    for detail in select key, value from jsonb_each(new.details) loop
      day := detail.value ->> 'verifiedOn';
      continue when day is null
        or day is not distinct from (previous.details -> detail.key ->> 'verifiedOn');
      if day !~ '^\d{4}-\d{2}-\d{2}$' or day::date > today then
        raise exception 'A verification date cannot be in the future' using errcode = 'check_violation';
      end if;
    end loop;
  end if;
  return new;
end $$;

-- Named to run after leads_clear_stale, which may remove a confirmation first.
create trigger leads_guard_confirmations before insert or update on public.leads
  for each row execute function private.guard_lead_confirmations();

create function private.guard_contact_date() returns trigger
language plpgsql set search_path = '' as $$
declare
  previous timestamptz;
begin
  if tg_op = 'UPDATE' then
    previous := old.checked_at;
  end if;
  if new.checked_at is distinct from previous and new.checked_at > clock_timestamp() then
    raise exception 'A confirmation cannot be dated in the future' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger lead_contacts_guard_date before insert or update on public.lead_contacts
  for each row execute function private.guard_contact_date();

-- -------------------------------------------------------------------- Grants

revoke execute on function
  private.address_words(text), private.address_unit(text), private.address_street(text),
  private.business_key(text), private.street_in_town(text, text),
  private.same_building(public.permits, public.permits),
  private.same_location(public.permits, public.permits),
  private.conflicting_leads(text, uuid[], uuid), private.lead_permit_ids(uuid),
  private.lock_business(text), private.is_duplicate_lead(uuid),
  private.refuse_duplicate_permit(), private.refuse_duplicate_lead(),
  private.refuse_duplicate_qualification(), private.guard_lead_confirmations(),
  private.guard_contact_date(), private.lead_conflicts(uuid), public.lead_conflicts(uuid)
from public, anon;

-- Text helpers: used by the suggestion functions and the index, as the writer.
grant execute on function
  private.address_words(text), private.address_unit(text), private.address_street(text),
  private.business_key(text), private.street_in_town(text, text),
  private.same_building(public.permits, public.permits)
to authenticated, service_role;

grant execute on function private.lead_conflicts(uuid), public.lead_conflicts(uuid) to authenticated;
