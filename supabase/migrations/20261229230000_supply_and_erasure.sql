-- M26: an erased contact stops being usable, a refusal outlives erasure, and a
-- shared phone or email is a possible duplicate.
--
-- Removed contacts are remembered only as a digest of the number or address. A
-- phone number can be guessed back from its digest, so this table is private.
-- Sent emails, delivered copies and the lead history are not rewritten.

create table private.removed_contacts (
  hash bytea not null,
  reason text not null check (reason in ('erased', 'do_not_contact')),
  at timestamptz not null default clock_timestamp(),
  -- Set when an admin clears the flag on the same number or address, recorded again.
  lifted_at timestamptz,
  primary key (hash, reason)
);
revoke all on private.removed_contacts from public, anon, authenticated, service_role;

create function private.removed_hash(p_kind text, p_value text) returns bytea
language sql immutable set search_path = '' as $$
  select sha256(convert_to(p_kind || ':' || private.contact_base(p_kind, p_value), 'UTF8'));
$$;

create function private.is_erased(p_kind text, p_value text) returns boolean
language sql stable security definer set search_path = '' as $$
  select btrim(coalesce(p_value, '')) <> '' and exists (
    select 1 from private.removed_contacts r
     where r.hash = private.removed_hash(p_kind, p_value) and r.reason = 'erased' and r.lifted_at is null);
$$;

-- A number or address seen again keeps what was said about it.
create function private.recall_removed_contact() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  said text;
begin
  if new.kind = 'person' or new.erased_at is not null or new.flag <> 'none' then
    return new;
  end if;
  select r.reason into said from private.removed_contacts r
   where r.hash = private.removed_hash(new.kind, new.value) and r.lifted_at is null
   order by r.reason limit 1;  -- do_not_contact sorts first
  if said = 'do_not_contact' then
    new.flag := 'do_not_contact';
    new.flag_reason := 'Marked do not contact before';
  elsif said = 'erased' then
    new.flag := 'needs_review';
    new.flag_reason := 'Erased before. Clear this only if it may be used again.';
  end if;
  return new;
end $$;
create trigger business_contacts_recall before insert on public.business_contacts
  for each row execute function private.recall_removed_contact();

create function private.remember_refusal() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'person' or new.erased_at is not null or new.flag = old.flag then
    return null;
  end if;
  if new.flag = 'do_not_contact' then
    insert into private.removed_contacts (hash, reason)
    values (private.removed_hash(new.kind, new.value), 'do_not_contact')
    on conflict (hash, reason) do update set lifted_at = null, at = clock_timestamp();
  elsif new.flag = 'none' then
    update private.removed_contacts set lifted_at = clock_timestamp()
     where hash = private.removed_hash(new.kind, new.value) and lifted_at is null;
  end if;
  return null;
end $$;
create trigger business_contacts_remember after update of flag on public.business_contacts
  for each row execute function private.remember_refusal();

revoke execute on function
  private.removed_hash(text, text), private.is_erased(text, text),
  private.recall_removed_contact(), private.remember_refusal()
from public, anon, authenticated;

insert into private.removed_contacts (hash, reason)
select private.removed_hash(c.kind, c.value), 'do_not_contact'
  from public.business_contacts c
 where c.flag = 'do_not_contact' and c.kind <> 'person' and c.erased_at is null
on conflict do nothing;

-- As before, holding a lead whose contact was erased.
create or replace function private.lead_problem(p_lead_id uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  lead public.leads;
begin
  select * into lead from public.leads l where l.id = p_lead_id;
  if lead.qualified_at is null or lead.invalidated_at is not null then
    return 'lead_not_qualified';
  end if;
  if not exists (
    select 1 from public.permits p join public.counties c on c.id = p.county_id
     where p.id = lead.main_permit_id and c.is_live
  ) then
    return 'county_not_live';
  end if;
  if private.is_duplicate_lead(p_lead_id) then
    return 'duplicate_lead';
  end if;
  if exists (
    select 1 from public.lead_contacts c
     where c.lead_id = p_lead_id and c.state = 'verified' and private.is_erased(c.type, c.value)
  ) then
    return 'contact_removed';
  end if;
  return null;
end $$;

-- As before, never sending an email that names an erased contact.
create or replace function private.claim_send(p_send_id uuid, p_proof text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  target public.report_sends;
begin
  perform private.require_admin();
  if not private.proves('claim.' || p_send_id, p_proof) then
    return jsonb_build_object('result', 'not_set_up');
  end if;
  select * into target from public.report_sends s where s.id = p_send_id for update;
  if not found or target.status <> 'sending' then
    return jsonb_build_object('result', 'gone');
  end if;
  if target.attempt_open and target.last_attempt_at > clock_timestamp() - interval '1 minute' then
    return jsonb_build_object('result', 'busy');
  end if;
  if target.first_attempt_at < clock_timestamp() - interval '23 hours' then
    return jsonb_build_object('result', 'expired');
  end if;
  -- The email as written down may name a contact erased since. Never sent, first try included.
  if exists (
    select 1 from public.report_send_items i
     cross join lateral jsonb_array_elements(i.lead -> 'contacts') k
     where i.send_id = p_send_id and private.is_erased(k ->> 'type', k ->> 'value')
  ) then
    return jsonb_build_object('result', 'held');
  end if;
  -- A retry may be the first time the email really leaves, so it is checked again.
  if target.attempts > 0 and exists (
    select 1 from public.report_send_items i
     where i.send_id = p_send_id
       and coalesce(private.lead_problem(i.lead_id),
                    private.company_problem(i.lead_id, target.company_id, clock_timestamp()))
           is not null
  ) then
    return jsonb_build_object('result', 'held');
  end if;
  update public.report_sends set
    attempts = attempts + 1, attempt_open = true,
    first_attempt_at = coalesce(first_attempt_at, clock_timestamp()),
    last_attempt_at = clock_timestamp(),
    uncertain_before = may_have_left, may_have_left = true
   where id = p_send_id;
  return jsonb_build_object(
    'result', 'claimed', 'to', target.recipient_email, 'subject', target.subject,
    'html', target.html, 'text', target.body_text);
end $$;

-- As before, with a shared phone or email, and contacts refused or erased earlier.
create or replace function private.lead_concerns(p_lead_id uuid)
returns table (kind text, signature text, detail text)
language sql stable security definer set search_path = '' as $$
  with lead as (
    select * from public.leads l where l.id = p_lead_id and l.invalidated_at is null
  ),
  candidates as (
    select c.*, lp.lead_id from public.lead_permits lp
      join public.business_candidates c on c.permit_id = lp.permit_id
     where lp.lead_id = p_lead_id
  ),
  -- Someone confirmed the lead's own name here, which answers the two below.
  own_name_confirmed as (
    select exists (
      select 1 from candidates c, lead l
       where c.status = 'confirmed' and private.business_has_name(c.business_id, l.business_name)
    ) as yes
  ),
  -- Other leads at this location. Usually none, and then no name is compared.
  neighbours as materialized (
    select other.id, other.business_name, private.business_key(other.business_name) as key
      from lead l
      join public.permits mine on mine.id = l.main_permit_id
      join public.leads other on other.id <> l.id and other.invalidated_at is null
      join public.permits theirs on theirs.id = other.main_permit_id and theirs.removed_at is null
     where private.same_location(mine, theirs)
  ),
  names as materialized (
    select b.id, private.business_key(n.name) as key
      from public.businesses b
     cross join lateral unnest(array[b.name, b.legal_name] || b.other_names) as n(name)
     where not private.is_blank(n.name) and exists (select 1 from neighbours)
  ),
  -- The businesses, merged ones together, that go by this lead's name.
  own as materialized (
    select distinct private.business_group(n.id) as root from names n, lead l
     where n.key = private.business_key(l.business_name)
  )
  select 'identity_rejected', c.id || ':' || extract(epoch from c.decided_at),
         'Identity research rejected this business at this permit: ' || c.note
    from candidates c, lead l, own_name_confirmed o
   where c.status = 'rejected' and not o.yes
     and private.business_has_name(c.business_id, l.business_name)
  union all
  select 'different_business', c.id || ':' || extract(epoch from c.decided_at),
         'Identity research confirmed a different business here: ' || b.name
    from candidates c join public.businesses b on b.id = c.business_id, lead l, own_name_confirmed o
   where c.status = 'confirmed' and c.role = 'occupant' and c.permit_id = l.main_permit_id and not o.yes
  union all
  select 'other_name_duplicate', o.id::text,
         'Another lead at this location may be the same business under another name: ' || o.business_name
    from neighbours o
   where exists (
     select 1 from names n
      where n.key = o.key and private.business_group(n.id) in (select root from own))
  union all
  -- Another name nobody recorded: the same phone or email at the same location.
  select distinct 'other_name_duplicate', o.id::text,
         'Another lead at this location has the same phone or email and may be the same business: ' || o.business_name
    from neighbours o
    join public.lead_contacts theirs on theirs.lead_id = o.id and btrim(theirs.value) <> ''
    join public.lead_contacts mine
      on mine.lead_id = p_lead_id and mine.type = theirs.type and btrim(mine.value) <> ''
     and private.contact_base(mine.type, mine.value) = private.contact_base(theirs.type, theirs.value)
   where exists (select 1 from lead)
     -- Names that already match are the duplicate rule's, or reported above.
     and o.key <> (select private.business_key(l.business_name) from lead l)
     and not exists (select 1 from names n where n.key = o.key and private.business_group(n.id) in (select root from own))
  union all
  -- Refused or erased earlier, then typed straight onto a lead.
  select 'contact_flagged', 'removed:' || encode(r.hash, 'hex') || ':' || r.reason,
         case r.reason when 'do_not_contact' then 'This ' || v.type || ' was marked do not contact before'
                       else 'This ' || v.type || ' was erased before and will not be sent' end
    from lead l
    join public.lead_contacts v on v.lead_id = l.id and btrim(v.value) <> ''
    join private.removed_contacts r
      on r.hash = private.removed_hash(v.type, v.value) and r.lifted_at is null
   -- An erasure already noted on this lead isn't said twice.
   where (r.reason = 'do_not_contact' or not exists (
     select 1 from public.lead_concern_events e where e.lead_id = l.id and e.kind = 'contact_erased'))
     and not exists (
     select 1 from public.business_contacts x
      where x.kind = v.type and x.erased_at is null and x.flag <> 'none'
        and private.contact_base(x.kind, x.value) = private.contact_base(v.type, v.value))
  union all
  select 'contact_flagged', x.id || ':' || md5(x.flag || x.flag_reason),
         case x.flag
           when 'do_not_contact' then 'Marked do not contact in contact research'
           when 'rejected' then 'Rejected in contact research'
           when 'outdated' then 'Marked outdated in contact research'
           else 'Marked for review in contact research'
         end || ' (' || v.type || '): ' || x.flag_reason
    from lead l
    join public.lead_contacts v on v.lead_id = l.id and v.state = 'verified'
    join public.business_contacts x
      on x.kind = v.type and x.erased_at is null and x.flag <> 'none'
     and private.contact_base(x.kind, x.value) = private.contact_base(v.type, v.value)
  union all
  select e.kind, e.signature, 'A contact this lead relies on was erased from contact research'
    from public.lead_concern_events e, lead l
   where e.lead_id = l.id and e.action = 'raised'
  union all
  select 'county_changed', r.permit_id || ':' || r.seq,
         'The county file has a newer row for this permit that nobody has reviewed'
    from lead l
    join public.lead_permits lp on lp.lead_id = l.id
    join public.county_permit_records r on r.permit_id = lp.permit_id
   where r.needs_review and r.reviewed_at is null;
$$;

-- As before, also removing the copies on leads nothing was sent from.
create or replace function private.erase_contact(p_contact_id uuid, p_version timestamptz) returns text
language plpgsql security definer set search_path = '' as $$
declare
  c public.business_contacts;
  ids uuid[];
  gone record;
  lead public.leads;
  lead_permits uuid[];
  returned boolean;
  keys text[];
  contact_values text[];
  names text[];
begin
  perform private.require_identity_admin();
  select * into c from public.business_contacts x where x.id = p_contact_id for update;
  if not found or c.erased_at is not null or c.updated_at is distinct from p_version then
    return 'stale';
  end if;
  ids := c.id || array(select d.id from public.business_contacts d where d.person_id = c.id and d.erased_at is null);
  -- Read before they are blanked: what to remember, and what to look for on leads.
  insert into private.removed_contacts (hash, reason)
  select private.removed_hash(x.kind, x.value), 'erased'
    from public.business_contacts x where x.id = any (ids) and x.kind <> 'person'
  on conflict (hash, reason) do update set lifted_at = null, at = clock_timestamp();
  keys := array(select x.kind || ':' || private.contact_base(x.kind, x.value)
                  from public.business_contacts x where x.id = any (ids) and x.kind <> 'person');
  contact_values := array(select lower(x.value) from public.business_contacts x where x.id = any (ids) and x.kind <> 'person');
  names := array(select private.text_key(x.value) from public.business_contacts x where x.id = any (ids) and x.kind = 'person');
  perform set_config('sitesignal.erasing', 'on', true);
  delete from public.contact_sources s where s.contact_id = any (ids);
  perform set_config('sitesignal.erasing', 'off', true);
  update public.business_contacts
     set value = '', job_title = '', flag_reason = '', erased_at = clock_timestamp(), updated_at = clock_timestamp()
   where id = any (ids);

  -- Copies on leads nothing has been sent from. One already sent, or on its way, is
  -- history: it stays, and lead_problem and claim_send stop it going out again.
  for gone in
    select l.id from public.leads l
     where (exists (select 1 from public.lead_contacts k
                     where k.lead_id = l.id and btrim(k.value) <> ''
                       and k.type || ':' || private.contact_base(k.type, k.value) = any (keys))
            or exists (select 1 from jsonb_each(l.details) d
                        where private.text_key(d.value ->> 'value') = any (names)
                           or lower(d.value ->> 'value') = any (contact_values)))
       and not private.lead_was_delivered(l.id)
       and not exists (select 1 from public.report_send_items i
                         join public.report_sends s on s.id = i.send_id
                        where i.lead_id = l.id and s.status = 'sending')
     order by l.id
  loop
    lead_permits := private.lead_permit_ids(gone.id);
    perform 1 from public.permits p where p.id = any (lead_permits) order by p.id for update;
    select * into lead from public.leads l where l.id = gone.id for update;
    -- Another verified contact keeps a qualified lead qualified.
    returned := lead.qualified_at is not null and not exists (
      select 1 from public.lead_contacts k
       where k.lead_id = gone.id and k.state = 'verified'
         and not (k.type || ':' || private.contact_base(k.type, k.value) = any (keys)));
    if returned then
      update public.leads set qualified_at = null, qualified_by = null where id = gone.id;
      update public.permits set research_status = 'in_research' where id = any (lead_permits);
    end if;
    update public.lead_contacts k
       set value = '', source_url = '', state = 'not_researched', method = null,
           checked_at = null, checked_by = null
     where k.lead_id = gone.id and btrim(k.value) <> ''
       and k.type || ':' || private.contact_base(k.type, k.value) = any (keys);
    update public.leads l set details = coalesce((
        select jsonb_object_agg(d.key, d.value) from jsonb_each(l.details) d
         where not (coalesce(private.text_key(d.value ->> 'value') = any (names), false)
                    or coalesce(lower(d.value ->> 'value') = any (contact_values), false))), '{}')
     where l.id = gone.id;
    -- Recorded after the removal, so the history does not copy the value again.
    if returned then
      perform private.record_lead_event(gone.id, lead_permits, 'returned_by_correction', 'A contact was erased');
    end if;
  end loop;
  perform private.log_contact('erased', c.business_id, c.id);
  return 'saved';
end $$;

-- The API returns at most 1,000 rows from a set, and a county month can hold more:
-- the rows past that looked refused on screen. One value isn't cut off.
drop function public.import_county_permits(jsonb, boolean, text, text, uuid, text);
create function public.import_county_permits(
  p_rows jsonb, p_commit boolean, p_file_name text, p_file_sha256 text,
  p_authority_id uuid, p_source_url text
) returns jsonb
language sql security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by r.row_number), '[]')
    from private.import_county_permits(
      p_rows, p_commit, p_file_name, p_file_sha256, p_authority_id, p_source_url) r;
$$;
revoke execute on function public.import_county_permits(jsonb, boolean, text, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.import_county_permits(jsonb, boolean, text, text, uuid, text)
  to authenticated;
