-- M23: the work queue for qualifying and matching.
--
-- Nothing here changes the nine requirements or who may receive a lead. It reads
-- qualification_missing and matching_companies as they are, so an answer is
-- worked out when asked and can't go stale. Qualifying and assigning still go
-- through qualify_lead and assign_lead, and only when an admin asks.
--
-- New: "concerns" (research that contradicts a lead), a record of who looked at
-- each, and an all-or-nothing assignment of several companies.

-- -------------------------------------------------------------------- History

create table public.lead_concern_events (
  id bigint generated always as identity primary key,
  -- No foreign keys: the history must outlive what it describes.
  lead_id uuid not null,
  kind text not null check (kind in (
    'identity_rejected', 'different_business', 'other_name_duplicate', 'contact_flagged',
    'contact_erased', 'county_changed'
  )),
  -- Which facts it was about. New facts make a new concern.
  signature text not null check (length(signature) <= 200),
  action text not null check (action in ('raised', 'reviewed')),
  note text not null default '' check (length(note) <= 500),
  actor_id uuid,
  actor_email text not null default '',
  at timestamptz not null default clock_timestamp(),
  unique (lead_id, kind, signature, action)
);

alter table public.lead_concern_events enable row level security;
revoke all on public.lead_concern_events from anon, authenticated;
revoke insert, update, delete, truncate on public.lead_concern_events from service_role;
grant select on public.lead_concern_events to authenticated, service_role;
create policy "admins read" on public.lead_concern_events
  for select to authenticated using ((select private.is_admin()));
create policy "live session only" on public.lead_concern_events as restrictive for all to authenticated
  using ((select private.session_is_live())) with check ((select private.session_is_live()));
create trigger lead_concern_events_permanent before update or delete on public.lead_concern_events
  for each row execute function public.refuse_history_change();
create trigger lead_concern_events_no_truncate before truncate on public.lead_concern_events
  for each statement execute function public.refuse_history_change();

-- ------------------------------------------------------------------- Concerns

/* Whether this is one of the names of the business, or of one merged with it. */
create function private.business_has_name(p_business_id uuid, p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  -- Names are compared first: working out a merge group is the dearer half.
  with named as materialized (
    select b.id from public.businesses b
     cross join lateral unnest(array[b.name, b.legal_name] || b.other_names) as n(name)
     where not private.is_blank(n.name)
       and private.business_key(n.name) = private.business_key(p_name)
  )
  select exists (
    select 1 from named where private.business_group(named.id) = private.business_group(p_business_id));
$$;

/* A phone without its extension, so a number is recognised with or without one. */
create function private.contact_base(p_kind text, p_value text) returns text
language sql immutable set search_path = '' as $$
  select case when p_kind = 'phone'
              then split_part(private.contact_key(p_kind, p_value), 'x', 1)
              else private.contact_key(p_kind, p_value) end;
$$;

/* What the research says against a lead, whether or not anyone has looked. */
create function private.lead_concerns(p_lead_id uuid)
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

create function private.has_open_concern(p_lead_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.lead_concerns(p_lead_id) c
     where not exists (
       select 1 from public.lead_concern_events e
        where e.lead_id = p_lead_id and e.kind = c.kind and e.signature = c.signature
          and e.action = 'reviewed'));
$$;

/*
 * Erasing leaves no value to compare afterwards, so the leads relying on it are
 * noted at the time, by id only.
 */
create function private.note_erased_contact() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.erased_at is null and new.erased_at is not null and old.kind in ('phone', 'email') then
    insert into public.lead_concern_events (lead_id, kind, signature, action, actor_id, actor_email)
    select v.lead_id, 'contact_erased', old.id::text, 'raised', auth.uid(),
           coalesce((select u.email from public.users u where u.id = auth.uid()), '')
      from public.lead_contacts v join public.leads l on l.id = v.lead_id
     where l.invalidated_at is null and v.state = 'verified' and v.type = old.kind
       and private.contact_base(v.type, v.value) = private.contact_base(old.kind, old.value)
    on conflict do nothing;
  end if;
  return new;
end $$;
create trigger business_contacts_note_erased before update of erased_at on public.business_contacts
  for each row execute function private.note_erased_contact();

-- ---------------------------------------------------------------------- Queue

create function private.require_queue_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() or not private.session_is_live() then
    raise exception 'Only admins can review leads' using errcode = 'insufficient_privilege';
  end if;
end $$;

/* The newest change to any permit of a lead: what an approval was looking at. */
create function private.permits_changed_at(p_permits uuid[]) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select max(p.updated_at) from public.permits p where p.id = any (p_permits);
$$;

/*
 * Every lead that still needs someone: not yet qualified, qualified with a spot
 * open, or with a concern. p_lead_id narrows it to one, whatever its state.
 */
create function private.lead_review(p_lead_id uuid)
returns table (
  lead_id uuid, permit_id uuid, qualified_at timestamptz, version timestamptz,
  checked timestamptz, missing text[], duplicate boolean, county_live boolean,
  spots int, facts jsonb, concerns jsonb, companies jsonb
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_queue_admin();
  return query
  with base as (
    select l as lead, p as permit,
           (select count(*)::int from public.lead_assignments a where a.lead_id = l.id) as spots,
           coalesce((
             select jsonb_agg(jsonb_build_object(
                      'kind', c.kind, 'signature', c.signature, 'detail', c.detail,
                      'reviewedBy', e.actor_email, 'reviewedAt', e.at, 'note', e.note)
                    order by c.kind, c.signature)
               from private.lead_concerns(l.id) c
               left join public.lead_concern_events e
                 on e.lead_id = l.id and e.kind = c.kind and e.signature = c.signature
                and e.action = 'reviewed'), '[]'::jsonb) as concerns
      from public.leads l
      join public.permits p on p.id = l.main_permit_id
     where l.invalidated_at is null
       and p.removed_at is null
       and p.research_status in ('new', 'in_research', 'qualified')
       and (p_lead_id is null or l.id = p_lead_id)
  )
  select (b.lead).id, (b.permit).id, (b.lead).qualified_at, (b.lead).updated_at,
         private.permits_changed_at(private.lead_permit_ids((b.lead).id)),
         private.qualification_missing((b.lead).id),
         private.is_duplicate_lead((b.lead).id),
         coalesce((select k.is_live from public.counties k where k.id = (b.permit).county_id), false),
         b.spots,
         jsonb_build_object(
           'businessName', (b.lead).business_name, 'businessType', (b.lead).business_type,
           'address', (b.permit).address, 'city', (b.permit).city,
           'projectType', (b.permit).project_type, 'issueDate', (b.permit).issue_date,
           'permitNumber', (b.permit).permit_number,
           'addressAt', (b.lead).address_confirmed_at,
           'addressBy', (select u.email from public.users u where u.id = (b.lead).address_confirmed_by),
           'reason', (b.lead).reason, 'evidenceSource', (b.lead).evidence_source,
           'evidenceDetail', (b.lead).evidence_detail,
           'evidenceAt', (b.lead).evidence_confirmed_at,
           'evidenceBy', (select u.email from public.users u where u.id = (b.lead).evidence_confirmed_by),
           'askFor', (b.lead).ask_for_title,
           'contacts', (
             select coalesce(jsonb_agg(jsonb_build_object(
                      'type', v.type, 'value', v.value, 'state', v.state, 'at', v.checked_at,
                      'by', (select u.email from public.users u where u.id = v.checked_by))
                    order by v.type), '[]'::jsonb)
               from public.lead_contacts v where v.lead_id = (b.lead).id)),
         b.concerns,
         case when (b.lead).qualified_at is null or b.spots >= 3 then '[]'::jsonb
         else coalesce((
           select jsonb_agg(to_jsonb(m)) from private.matching_companies((b.lead).id) m), '[]'::jsonb)
         end
    from base b
   where p_lead_id is not null
      or (b.lead).qualified_at is null
      or b.spots < 3
      or exists (select 1 from jsonb_array_elements(b.concerns) x where x ->> 'reviewedAt' is null)
   order by (b.lead).created_at desc, (b.lead).id;
end $$;

-- -------------------------------------------------------------------- Actions

/*
 * "I looked and it's fine", for the facts as they are now. Returns saved or
 * stale. Saying it twice records it once.
 */
create function private.review_concern(
  p_lead_id uuid, p_kind text, p_signature text, p_note text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  why text := btrim(coalesce(p_note, ''));
begin
  perform private.require_queue_admin();
  if private.is_blank(why) or length(why) > 500 then
    raise exception 'Say what you checked, in up to 500 characters' using errcode = 'check_violation';
  end if;
  perform 1 from public.leads l where l.id = p_lead_id for update;
  if not exists (
    select 1 from private.lead_concerns(p_lead_id) c
     where c.kind = p_kind and c.signature = p_signature
  ) then
    return 'stale';
  end if;
  insert into public.lead_concern_events (lead_id, kind, signature, action, note, actor_id, actor_email)
  values (p_lead_id, p_kind, p_signature, 'reviewed', why, auth.uid(),
          coalesce((select u.email from public.users u where u.id = auth.uid()), ''))
  on conflict do nothing;
  return 'saved';
end $$;

/*
 * Approval from the queue: qualify_lead, after checking that neither the lead
 * nor its permits moved and that no concern is waiting. p_checked is what the
 * queue showed. Returns what qualify_lead does, or {"status": "review"}.
 */
create function private.approve_lead(p_lead_id uuid, p_version timestamptz, p_checked timestamptz)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  lead public.leads;
  claim record;
begin
  perform private.require_queue_admin();
  select * into lead from public.leads l where l.id = p_lead_id;
  if not found then
    return jsonb_build_object('status', 'stale');
  end if;
  select * into claim from private.claim_research(lead.main_permit_id, p_version);
  if not claim.ok or claim.lead_id is distinct from p_lead_id
     or private.permits_changed_at(claim.permits) is distinct from p_checked then
    return jsonb_build_object('status', 'stale');
  end if;
  if private.has_open_concern(p_lead_id) then
    return jsonb_build_object('status', 'review');
  end if;
  return private.qualify_lead(p_lead_id, p_version);
end $$;

/*
 * The suggested companies, all or none: each goes through assign_lead, so every
 * rule and lock is the same as for one. A company that already has the lead is
 * fine, which makes asking again harmless. Returns assigned, review, stale or
 * the first reason a company can't have it.
 */
create function private.assign_companies(p_lead_id uuid, p_version timestamptz, p_companies uuid[])
returns text
language plpgsql security definer set search_path = '' as $$
declare
  one uuid;
  answer text;
begin
  perform private.require_queue_admin();
  if coalesce(cardinality(p_companies), 0) not between 1 and 3 then
    raise exception 'Choose one to three companies' using errcode = 'check_violation';
  end if;
  -- Same order as every change to a lead: permits, then the lead.
  perform 1 from public.permits p
    join public.lead_permits lp on lp.permit_id = p.id
   where lp.lead_id = p_lead_id order by p.id for update of p;
  perform 1 from public.leads l where l.id = p_lead_id for update;
  if private.has_open_concern(p_lead_id) then
    return 'review';
  end if;
  begin
    for one in select distinct c from unnest(p_companies) c order by c loop
      answer := private.assign_lead(p_lead_id, one, p_version);
      if answer not in ('assigned', 'already_assigned') then
        raise exception using errcode = 'P0001', message = answer;
      end if;
    end loop;
  exception when raise_exception then
    return sqlerrm;
  end;
  return 'assigned';
end $$;

-- ------------------------------------------------------------------- Wrappers

create function public.lead_review(p_lead_id uuid default null)
returns table (
  lead_id uuid, permit_id uuid, qualified_at timestamptz, version timestamptz,
  checked timestamptz, missing text[], duplicate boolean, county_live boolean,
  spots int, facts jsonb, concerns jsonb, companies jsonb
)
language sql stable security invoker set search_path = '' as $$
  select * from private.lead_review(p_lead_id);
$$;
create function public.review_concern(p_lead_id uuid, p_kind text, p_signature text, p_note text)
returns text language sql security invoker set search_path = '' as $$
  select private.review_concern(p_lead_id, p_kind, p_signature, p_note);
$$;
create function public.approve_lead(p_lead_id uuid, p_version timestamptz, p_checked timestamptz)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.approve_lead(p_lead_id, p_version, p_checked);
$$;
create function public.assign_companies(p_lead_id uuid, p_version timestamptz, p_companies uuid[])
returns text language sql security invoker set search_path = '' as $$
  select private.assign_companies(p_lead_id, p_version, p_companies);
$$;

revoke execute on function
  private.business_has_name(uuid, text), private.contact_base(text, text),
  private.lead_concerns(uuid), private.has_open_concern(uuid), private.note_erased_contact(),
  private.require_queue_admin(), private.permits_changed_at(uuid[]),
  private.lead_review(uuid), private.review_concern(uuid, text, text, text),
  private.approve_lead(uuid, timestamptz, timestamptz),
  private.assign_companies(uuid, timestamptz, uuid[]),
  public.lead_review(uuid), public.review_concern(uuid, text, text, text),
  public.approve_lead(uuid, timestamptz, timestamptz),
  public.assign_companies(uuid, timestamptz, uuid[])
from public, anon, authenticated;

grant execute on function
  private.lead_review(uuid), private.review_concern(uuid, text, text, text),
  private.approve_lead(uuid, timestamptz, timestamptz),
  private.assign_companies(uuid, timestamptz, uuid[]),
  public.lead_review(uuid), public.review_concern(uuid, text, text, text),
  public.approve_lead(uuid, timestamptz, timestamptz),
  public.assign_companies(uuid, timestamptz, uuid[])
to authenticated;
