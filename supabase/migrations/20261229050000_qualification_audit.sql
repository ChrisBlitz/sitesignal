-- M9 audit fixes. Changes no business rule and no existing row.
--
-- * A change to a permit's facts makes a page opened before it out of date.
-- * A permit can only join a Qualified, Early Watch or Not relevant lead from
--   the same location, after the admin confirms, and it is recorded.
-- * A lead marked incorrect is reported as "incorrect", not "qualified".
-- * Text made only of invisible characters is refused.
-- * The server key can read the lead tables but no longer write them. Every
--   write goes through a function that records who did it.

-- ----------------------------------------------------------------- Visibility

/* Empty, or only spaces, control, format and filler characters. */
create function private.is_blank(value text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(value, '') ~ (
    '^[\s\u0001-\u001f\u007f-\u00a0\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5'
    || '\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164'
    || '\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb\U000e0000-\U000e0fff]*$'
  );
$$;

create function private.details_visible(details jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select not exists (
    select 1 from jsonb_each(details) d
     where d.value ->> 'value' <> '' and private.is_blank(d.value ->> 'value'));
$$;

revoke execute on function private.is_blank(text), private.details_visible(jsonb)
  from public, anon;
grant execute on function private.is_blank(text), private.details_visible(jsonb)
  to authenticated, service_role;

-- "not valid": applies to everything written from now on; existing rows stay.
alter table public.leads
  add constraint leads_text_visible check (
    (business_name = '' or not private.is_blank(business_name))
    and (ask_for_title = '' or not private.is_blank(ask_for_title))
    and (reason = '' or not private.is_blank(reason))
    and (evidence_detail = '' or not private.is_blank(evidence_detail))
    and (invalidated_reason = '' or not private.is_blank(invalidated_reason))
    and private.details_visible(details)
  ) not valid;
alter table public.lead_contacts
  add constraint lead_contacts_text_visible
  check (value = '' or not private.is_blank(value)) not valid;
alter table public.early_watch
  add constraint early_watch_text_visible check (
    not private.is_blank(waiting_reason)
    and (estimated_opening = '' or not private.is_blank(estimated_opening))
  ) not valid;
alter table public.lead_events
  add constraint lead_events_reason_visible
  check (reason = '' or not private.is_blank(reason)) not valid;
alter table public.permit_edits
  add constraint permit_edits_reason_visible
  check (reason = '' or not private.is_blank(reason)) not valid;
alter table public.permits
  add constraint permits_text_visible check (
    not private.is_blank(permit_number)
    and not private.is_blank(address)
    and not private.is_blank(city)
    and not private.is_blank(description)
    and (applicant = '' or not private.is_blank(applicant))
  ) not valid;

/* As before, but invisible text never satisfies a requirement. */
create or replace function private.qualification_missing(p_lead_id uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when private.is_blank(l.business_name) then 'business' end,
    case when l.business_type is null then 'businessType' end,
    case when private.is_blank(p.address) or l.address_confirmed_at is null then 'address' end,
    case when p.project_type is null then 'projectType' end,
    case when p.issue_date is null then 'issueDate' end,
    case when private.is_blank(p.permit_number) then 'permitNumber' end,
    case when private.is_blank(l.reason) or l.evidence_source = ''
           or private.is_blank(l.evidence_detail)
           or l.evidence_confirmed_at is null then 'opportunity' end,
    case when not exists (
      select 1 from public.lead_contacts c
       where c.lead_id = l.id
         and c.state = 'verified'
         and c.checked_at is not null and c.checked_by is not null
         and case c.type
               when 'phone' then c.method = 'phone_call'
                 and regexp_replace(btrim(c.value),
                       '\s*,?\s*(ext\.?|extension|x)\s*[0-9]{1,6}$', '', 'i') ~ '^[0-9\s().+-]+$'
                 and regexp_replace(
                       regexp_replace(btrim(c.value),
                         '\s*,?\s*(ext\.?|extension|x)\s*[0-9]{1,6}$', '', 'i'),
                       '[^0-9]', '', 'g') ~ '^1?[0-9]{10}$'
               else c.method = 'email_reply'
                 and btrim(c.value) ~
                   '^(?!\.)(?!.*\.\.)[A-Za-z0-9_''+.-]*[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$'
             end
    ) then 'contact' end,
    case when private.is_blank(l.ask_for_title) then 'askFor' end
  ], null)
    from public.leads l
    join public.permits p on p.id = l.main_permit_id
   where l.id = p_lead_id;
$$;

-- ------------------------------------------------------------------ Staleness

/*
 * A lead's version covers its permits' facts: a decision made on a page opened
 * before a correction is refused.
 */
create function private.permit_change_touches_lead() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.leads l set updated_at = now()
    from public.lead_permits lp
   where lp.permit_id = new.id and l.id = lp.lead_id;
  return null;
end $$;

create trigger permits_change_touches_lead
  after update on public.permits
  for each row
  when (
    (old.permit_number, old.issuing_authority_id, old.address, old.city, old.county_id,
     old.project_type, old.issue_date, old.applicant, old.description, old.source_url)
    is distinct from
    (new.permit_number, new.issuing_authority_id, new.address, new.city, new.county_id,
     new.project_type, new.issue_date, new.applicant, new.description, new.source_url)
  )
  execute function private.permit_change_touches_lead();

/*
 * The version is the lead's updated_at, or the permit's when it has no lead. A
 * missing version no longer matches anything.
 */
create or replace function private.claim_research(p_permit_id uuid, p_version timestamptz)
returns table (ok boolean, lead_id uuid, permits uuid[])
language plpgsql security definer set search_path = '' as $$
declare
  lead public.leads;
  ids uuid[];
  permit_version timestamptz;
begin
  if not private.is_admin() then
    raise exception 'Only admins can research leads' using errcode = 'insufficient_privilege';
  end if;
  ids := private.research_permits(p_permit_id);
  perform 1 from public.permits p where p.id = any (ids) order by p.id for update;
  select l.* into lead from public.leads l
    join public.lead_permits lp on lp.lead_id = l.id
   where lp.permit_id = p_permit_id
     for update of l;
  select p.updated_at into permit_version from public.permits p where p.id = p_permit_id;
  return query select
    coalesce(
      p_version = case when lead.id is null then permit_version else lead.updated_at end, false),
    lead.id,
    private.research_permits(p_permit_id);
end $$;

-- ----------------------------------------------------- What a permit shows as

/* The research status, except that a lead marked incorrect isn't "qualified". */
create function public.display_status(permit public.permits) returns text
language sql stable security invoker set search_path = '' as $$
  select case
    when permit.research_status = 'qualified' and exists (
      select 1 from public.lead_permits lp join public.leads l on l.id = lp.lead_id
       where lp.permit_id = permit.id and l.invalidated_at is not null
    ) then 'incorrect'
    else permit.research_status
  end;
$$;
revoke execute on function public.display_status(public.permits) from public, anon;
grant execute on function public.display_status(public.permits) to authenticated, service_role;

-- ------------------------------------------- Joining a lead that is decided

alter table public.lead_events
  drop constraint lead_events_kind_check,
  add constraint lead_events_kind_check check (kind in (
    'qualified', 'reopened', 'early_watch', 'not_relevant', 'marked_incorrect',
    'returned_by_correction', 'permit_added'
  ));

/* Holds whoever writes: a decided lead only takes permits from its location. */
create function private.refuse_other_location() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  main public.permits;
begin
  select p.* into main
    from public.leads l join public.permits p on p.id = l.main_permit_id
   where l.id = new.lead_id;
  if found and main.id <> new.permit_id
     and main.research_status in ('qualified', 'early_watch', 'not_relevant')
     and not exists (
       select 1 from public.permits p
        where p.id = new.permit_id and private.same_location(main, p))
  then
    raise exception 'other_location' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke execute on function private.refuse_other_location() from public, anon, authenticated;

create trigger lead_permits_refuse_other_location
  before insert or update of lead_id, permit_id on public.lead_permits
  for each row execute function private.refuse_other_location();

drop function public.attach_permit(uuid, timestamptz, uuid);
drop function private.attach_permit(uuid, timestamptz, uuid);

/*
 * Returns saved, stale, locked, duplicate, other_location or confirm. A lead
 * that is no longer being researched needs p_confirmed_status to name the
 * status the admin was shown.
 */
create function private.attach_permit(
  p_lead_id uuid, p_version timestamptz, p_permit_id uuid, p_confirmed_status text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  lead public.leads := private.claim_lead(p_lead_id, p_version);
  permit public.permits;
  main public.permits;
  decided boolean;
begin
  if lead.id is null then
    return 'stale';
  end if;
  select * into permit from public.permits p where p.id = p_permit_id for update;
  if not found or permit.removed_at is not null or permit.research_status not in ('new', 'in_research')
     or exists (select 1 from public.lead_permits lp where lp.permit_id = p_permit_id) then
    return 'locked';
  end if;

  select * into main from public.permits p where p.id = lead.main_permit_id;
  decided := main.research_status in ('qualified', 'early_watch', 'not_relevant');
  if decided then
    if not private.same_location(main, permit) then
      return 'other_location';
    end if;
    if p_confirmed_status is distinct from public.display_status(main) then
      return 'confirm';
    end if;
  end if;

  perform private.lock_business(lead.business_name);
  if exists (select 1 from private.conflicting_leads(lead.business_name, array[p_permit_id], p_lead_id)) then
    return 'duplicate';
  end if;

  begin
    insert into public.lead_permits (permit_id, lead_id, added_by)
    values (p_permit_id, p_lead_id, auth.uid());
    update public.permits set research_status = main.research_status where id = p_permit_id;
  exception when unique_violation then
    return 'duplicate';
  end;
  update public.leads set updated_at = now() where id = p_lead_id;
  if decided then
    perform private.record_lead_event(
      p_lead_id, private.lead_permit_ids(p_lead_id), 'permit_added',
      left('Added permit ' || permit.permit_number, 500));
  end if;
  return 'saved';
end $$;

create function public.attach_permit(
  p_lead_id uuid, p_version timestamptz, p_permit_id uuid, p_confirmed_status text default null
) returns text language sql security invoker set search_path = '' as $$
  select private.attach_permit(p_lead_id, p_version, p_permit_id, p_confirmed_status);
$$;

revoke execute on function
  private.attach_permit(uuid, timestamptz, uuid, text),
  public.attach_permit(uuid, timestamptz, uuid, text),
  private.permit_change_touches_lead()
from public, anon;
grant execute on function
  private.attach_permit(uuid, timestamptz, uuid, text),
  public.attach_permit(uuid, timestamptz, uuid, text)
to authenticated;

-- ---------------------------------------------------------------- Suggestions

/* As before, saying each lead's status and whether it is at this location. */
drop function public.similar_leads(uuid);
create function public.similar_leads(p_permit_id uuid)
returns table (
  lead_id uuid, business_name text, address text, city text, status text, same_location boolean
)
language sql stable security invoker set search_path = '' as $$
  select l.id, l.business_name, p.address, p.city,
         public.display_status(p), private.same_location(here, p)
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
   -- Those at this location first, so the limit never hides them.
   order by 6 desc, l.business_name, l.id
   limit 10;
$$;
revoke execute on function public.similar_leads(uuid) from public, anon;
grant execute on function public.similar_leads(uuid) to authenticated;
grant execute on function private.same_location(public.permits, public.permits) to authenticated;

-- ------------------------------------------------------------- The server key

/*
 * The application never writes these with the server key. Without the privilege,
 * that key can't forge who qualified a lead, mark one incorrect with no history,
 * or change a verified contact. It can still administer accounts, and a database
 * owner can switch off any of this.
 */
revoke insert, update, delete, truncate
  on public.leads, public.lead_permits, public.lead_contacts, public.early_watch
  from service_role;
