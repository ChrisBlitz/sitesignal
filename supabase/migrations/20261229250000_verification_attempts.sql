-- M27 follow-up: unanswered attempts, a fixed list of roles in place of free
-- text, a check for titled names, and public sources no longer clearing a
-- warning. New rules apply to new records; nothing stored is changed.

alter table public.verification_records
  drop constraint verification_records_dimension_check,
  drop constraint verification_records_method_check,
  add constraint verification_records_dimension_check check (dimension in
    ('queued', 'business', 'address', 'suite', 'occupancy', 'contact', 'opportunity', 'attempt')),
  add constraint verification_records_method_check check (method in
    ('', 'phone_conversation', 'email_reply', 'in_person', 'other_human', 'public_source',
     'no_phone_answer', 'no_email_reply', 'visit_nobody')),
  -- Trying and getting no answer is its own kind of record: it finds nothing out.
  add constraint verification_attempt check (
    (dimension = 'attempt') = (method in ('no_phone_answer', 'no_email_reply', 'visit_nobody'))
    and (dimension <> 'attempt' or outcome = 'unable'));

-- A role chosen from a list, so no name can be typed there.
alter table public.verification_records
  add constraint verification_role_from_list check (spoke_with in
    ('', 'front_desk', 'office_manager', 'practice_manager', 'facilities', 'owner', 'other_staff'))
  not valid;

-- Catches "Mr. X" and "ask for dr. X". It can't catch every name. "Dr" after a
-- capitalised word is left alone, being a street.
create function private.holds_titled_name(p_text text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(
    p_text ~ '(^|[^A-Za-z])(Mr|Mrs|Ms|Mx|mr|mrs|ms|mx)\.? +[A-Z][a-z]'
    or p_text ~ '(^|[.,;:!?(] *|(^| )[a-z]+ )[Dd]r\.? +(?!(Suite|Unit|Ste)\M)[A-Z][a-z]', false);
$$;
revoke execute on function private.holds_titled_name(text) from public, anon, authenticated;

alter table public.verification_records
  add constraint verification_no_titled_names check (not private.holds_titled_name(note)) not valid;
alter table public.value_assessments
  add constraint value_no_titled_names check (not private.holds_titled_name(rationale)) not valid;

-- As before, but a public source can't clear what a person recorded.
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
  -- A person recorded that the business, the space or the occupancy did not hold up.
  select 'identity_rejected', 'verification:' || v.id,
         'Business verification recorded the ' || v.dimension || ' as ' ||
         case v.outcome when 'rejected' then 'rejected' else 'conflicting' end || ': ' || v.note
    from lead l
    join public.lead_permits lp on lp.lead_id = l.id
   cross join lateral (
     select distinct on (r.dimension) r.* from public.verification_records r
      where r.permit_id = lp.permit_id and r.dimension in ('business', 'occupancy', 'suite')
        -- A website or listing never undoes what a person said.
        and not (r.method = 'public_source' and r.outcome in ('supported', 'unable'))
      order by r.dimension, r.seq desc) v
   where v.outcome in ('rejected', 'conflicting')
     and v.dimension in ('business', 'occupancy', 'suite')
  union all
  select 'county_changed', r.permit_id || ':' || r.seq,
         'The county file has a newer row for this permit that nobody has reviewed'
    from lead l
    join public.lead_permits lp on lp.lead_id = l.id
    join public.county_permit_records r on r.permit_id = lp.permit_id
   where r.needs_review and r.reviewed_at is null;
$$;
