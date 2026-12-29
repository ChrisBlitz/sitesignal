-- M27: what was checked about a business at a permit, by whom and how.
--
-- A notebook beside research. Nothing here makes a lead contact verified,
-- qualifies a lead or changes a requirement. Records are never edited or
-- removed, so they hold no phone number or email address: erasing a contact
-- could not reach them.

create function private.holds_contact(p_text text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_text ~* '[^[:space:]@/]+@[^[:space:]@/]+\.[a-z]{2,}'
    or p_text ~ '(^|[^0-9])(\+?1[ .-]?)?(\([0-9]{3}\)|[0-9]{3})[ .-]?[0-9]{3}[ .-]?[0-9]{4}([^0-9]|$)', false);
$$;

create table public.verification_records (
  id uuid primary key default gen_random_uuid(),
  -- The order they were recorded in; the newest per dimension is the answer.
  seq bigint generated always as identity unique,
  permit_id uuid not null references public.permits(id),
  dimension text not null check (dimension in
    ('queued', 'business', 'address', 'suite', 'occupancy', 'contact', 'opportunity')),
  outcome text not null check (outcome in
    ('added', 'confirmed', 'supported', 'conflicting', 'unable', 'rejected')),
  previous_outcome text not null default '',
  method text not null default '' check (method in
    ('', 'phone_conversation', 'email_reply', 'in_person', 'other_human', 'public_source')),
  spoke_with text not null default '' check (length(spoke_with) <= 100),
  name_seen text not null default '' check (length(name_seen) <= 200),
  address_seen text not null default '' check (length(address_seen) <= 200),
  suite_seen text not null default '' check (length(suite_seen) <= 50),
  contact_type text not null default '' check (contact_type in ('', 'phone', 'email')),
  source_url text not null default '' check (
    source_url = '' or (source_url ~* '^https?://[^[:space:]]+$' and length(source_url) <= 2000)
  ),
  note text not null default '' check (length(note) <= 500),
  -- The permit's address when this was checked. It stops counting if that changes.
  checked_address text not null,
  observed_on date not null check (observed_on >= date '2000-01-01'),
  actor_id uuid,
  actor_email text not null default '',
  at timestamptz not null default clock_timestamp(),
  constraint verification_queued check (
    (dimension = 'queued') = (outcome = 'added') and (dimension = 'queued') = (method = '')),
  -- Only a person's answer confirms. A website, listing or search never does.
  constraint verification_confirmed_by_a_person check (
    outcome <> 'confirmed' or (method <> 'public_source' and not private.is_blank(spoke_with))),
  constraint verification_other_is_described check (
    method <> 'other_human' or not private.is_blank(note)),
  constraint verification_public_has_link check (method <> 'public_source' or source_url <> ''),
  constraint verification_negative_says_why check (
    outcome not in ('conflicting', 'rejected') or not private.is_blank(note)),
  constraint verification_business_is_named check (
    dimension <> 'business' or outcome not in ('confirmed', 'supported') or not private.is_blank(name_seen)),
  constraint verification_contact_has_type check (
    dimension <> 'contact' or outcome not in ('confirmed', 'supported') or contact_type <> ''),
  constraint verification_no_contact_values check (
    not private.holds_contact(concat_ws(' | ', note, spoke_with, name_seen, address_seen, suite_seen))
    and not private.holds_contact(source_url))
);
create index verification_records_permit_idx on public.verification_records (permit_id, dimension, seq desc);

-- Whether the opportunity is worth anything to a cleaning company. Separate from
-- qualification.
create table public.value_assessments (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity unique,
  permit_id uuid not null references public.permits(id),
  tags text[] not null check (cardinality(tags) between 1 and 11 and tags <@ array[
    'commercial', 'post_construction', 'recurring_office', 'medical_office', 'outside_area',
    'wrong_type', 'no_opportunity', 'contact_unusable', 'uncertain', 'worth_research',
    'potentially_valuable']),
  rationale text not null check (
    length(rationale) <= 500 and not private.is_blank(rationale) and not private.holds_contact(rationale)),
  source text not null check (source in ('researcher', 'customer_feedback')),
  actor_id uuid,
  actor_email text not null default '',
  at timestamptz not null default clock_timestamp()
);
create index value_assessments_permit_idx on public.value_assessments (permit_id, seq desc);

do $$
declare
  target text;
begin
  foreach target in array array['verification_records', 'value_assessments']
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
    execute format(
      'create trigger %I before update or delete on public.%I for each row '
      'execute function public.refuse_history_change()', target || '_permanent', target);
    execute format(
      'create trigger %I before truncate on public.%I for each statement '
      'execute function public.refuse_history_change()', target || '_no_truncate', target);
  end loop;
end $$;

create function private.record_verification(p_permit_id uuid, p_values jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p public.permits;
  observed date := (p_values ->> 'observedOn')::date;
  dim text := p_values ->> 'dimension';
begin
  perform private.require_identity_admin();
  -- Locked so that two records can't both claim the same previous answer.
  select * into p from public.permits x where x.id = p_permit_id and x.removed_at is null for update;
  if not found then
    return 'removed';
  end if;
  if dim = 'queued' then
    raise exception 'Queue a permit with queue_for_verification' using errcode = 'check_violation';
  end if;
  -- A day of slack for time zones.
  if observed is null or observed > current_date + 1 then
    raise exception 'The date is in the future' using errcode = 'check_violation';
  end if;
  insert into public.verification_records
    (permit_id, dimension, outcome, previous_outcome, method, spoke_with, name_seen, address_seen,
     suite_seen, contact_type, source_url, note, checked_address, observed_on, actor_id, actor_email)
  values (
    p.id, dim, p_values ->> 'outcome',
    coalesce((select r.outcome from public.verification_records r
               where r.permit_id = p.id and r.dimension = dim order by r.seq desc limit 1), ''),
    coalesce(p_values ->> 'method', ''),
    btrim(coalesce(p_values ->> 'spokeWith', '')), btrim(coalesce(p_values ->> 'nameSeen', '')),
    btrim(coalesce(p_values ->> 'addressSeen', '')), btrim(coalesce(p_values ->> 'suiteSeen', '')),
    coalesce(p_values ->> 'contactType', ''), btrim(coalesce(p_values ->> 'sourceUrl', '')),
    btrim(coalesce(p_values ->> 'note', '')), p.address || ', ' || p.city, observed, auth.uid(),
    coalesce((select u.email from auth.users u where u.id = auth.uid()), '')
  );
  return 'saved';
end $$;

-- Adds permits to the verification list by number. Says which numbers matched nothing.
create function private.queue_for_verification(p_numbers text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  wanted text;
  p public.permits;
  found_one boolean;
  added integer := 0;
  already integer := 0;
  missing text[] := '{}';
begin
  perform private.require_identity_admin();
  if cardinality(p_numbers) > 100 then
    raise exception 'Add 100 permits at most at a time' using errcode = 'check_violation';
  end if;
  foreach wanted in array p_numbers loop
    found_one := false;
    for p in
      select * from public.permits x
       where lower(btrim(x.permit_number)) = lower(btrim(wanted)) and x.removed_at is null
       order by x.id for update
    loop
      found_one := true;
      if exists (select 1 from public.verification_records r where r.permit_id = p.id) then
        already := already + 1;
      else
        insert into public.verification_records
          (permit_id, dimension, outcome, checked_address, observed_on, actor_id, actor_email)
        values (p.id, 'queued', 'added', p.address || ', ' || p.city, current_date, auth.uid(),
          coalesce((select u.email from auth.users u where u.id = auth.uid()), ''));
        added := added + 1;
      end if;
    end loop;
    if not found_one then
      missing := missing || wanted;
    end if;
  end loop;
  return jsonb_build_object('added', added, 'already', already, 'missing', to_jsonb(missing));
end $$;

create function private.assess_value(p_permit_id uuid, p_values jsonb) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_identity_admin();
  perform 1 from public.permits x where x.id = p_permit_id and x.removed_at is null for share;
  if not found then
    return 'removed';
  end if;
  insert into public.value_assessments (permit_id, tags, rationale, source, actor_id, actor_email)
  values (
    p_permit_id, array(select distinct jsonb_array_elements_text(p_values -> 'tags')),
    btrim(p_values ->> 'rationale'), p_values ->> 'source', auth.uid(),
    coalesce((select u.email from auth.users u where u.id = auth.uid()), '')
  );
  return 'saved';
end $$;

create function public.record_verification(p_permit_id uuid, p_values jsonb)
returns text language sql security invoker set search_path = '' as $$
  select private.record_verification(p_permit_id, p_values);
$$;
create function public.queue_for_verification(p_numbers text[])
returns jsonb language sql security invoker set search_path = '' as $$
  select private.queue_for_verification(p_numbers);
$$;
create function public.assess_value(p_permit_id uuid, p_values jsonb)
returns text language sql security invoker set search_path = '' as $$
  select private.assess_value(p_permit_id, p_values);
$$;

revoke execute on function
  private.holds_contact(text), private.record_verification(uuid, jsonb),
  private.queue_for_verification(text[]), private.assess_value(uuid, jsonb),
  public.record_verification(uuid, jsonb), public.queue_for_verification(text[]),
  public.assess_value(uuid, jsonb)
from public, anon, authenticated;
grant execute on function
  private.record_verification(uuid, jsonb), private.queue_for_verification(text[]),
  private.assess_value(uuid, jsonb), public.record_verification(uuid, jsonb),
  public.queue_for_verification(text[]), public.assess_value(uuid, jsonb)
to authenticated;

-- As in M26, also raising what verification found against a lead's permits.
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
      where r.permit_id = lp.permit_id and r.dimension <> 'queued'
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
