-- M9: qualification, Early Watch, Not relevant and marking a lead incorrect.
--
-- The nine requirements are checked here from stored data. A permit can only be
-- "qualified" while it belongs to a lead a person qualified and that still
-- passes, whoever writes. Every decision is kept in a history that can only be
-- added to.
--
-- Nothing here changes or deletes existing rows.

-- ------------------------------------------------------------------ Columns

alter table public.leads
  -- No foreign keys on who: the record must outlive the account.
  add column qualified_at timestamptz,
  add column qualified_by uuid,
  add column invalidated_at timestamptz,
  add column invalidated_by uuid,
  add column invalidated_reason text not null default '' check (length(invalidated_reason) <= 500),
  add constraint leads_qualified_by_someone check ((qualified_at is null) = (qualified_by is null)),
  add constraint leads_invalidated check (
    case when invalidated_at is null then invalidated_by is null and invalidated_reason = ''
    else qualified_at is not null and invalidated_by is not null and btrim(invalidated_reason) <> ''
    end
  );

-- --------------------------------------------------------------- Early Watch

create table public.early_watch (
  permit_id uuid primary key references public.permits (id) on delete restrict,
  waiting_reason text not null check (btrim(waiting_reason) <> '' and length(waiting_reason) <= 500),
  -- Always an estimate, in the researcher's words.
  estimated_opening text not null default '' check (length(estimated_opening) <= 200),
  recheck_on date not null,
  created_by uuid,
  updated_at timestamptz not null default now()
);
create index early_watch_recheck_idx on public.early_watch (recheck_on);

-- ------------------------------------------------------------------- History

create table public.lead_events (
  id bigint generated always as identity primary key,
  -- No foreign keys: the history must outlive what it describes.
  lead_id uuid,
  permit_ids uuid[] not null,
  kind text not null check (kind in (
    'qualified', 'reopened', 'early_watch', 'not_relevant', 'marked_incorrect',
    'returned_by_correction'
  )),
  reason text not null default '' check (length(reason) <= 500),
  actor_id uuid,
  actor_email text not null default '',
  -- What the lead said at the time.
  snapshot jsonb not null default '{}',
  at timestamptz not null default clock_timestamp()
);
create index lead_events_permits_idx on public.lead_events using gin (permit_ids);
create index lead_events_lead_idx on public.lead_events (lead_id);

revoke insert, update, delete, truncate on public.lead_events from service_role;
create trigger lead_events_permanent before update or delete on public.lead_events
  for each row execute function public.refuse_history_change();
create trigger lead_events_no_truncate before truncate on public.lead_events
  for each statement execute function public.refuse_history_change();

-- -------------------------------------------------------------------- Access

alter table public.early_watch enable row level security;
alter table public.lead_events enable row level security;
revoke all on public.early_watch, public.lead_events from anon, authenticated;
grant select on public.early_watch, public.lead_events to authenticated;

do $$
declare
  target text;
begin
  foreach target in array array['early_watch', 'lead_events'] loop
    execute format(
      'create policy "admins read" on public.%I for select to authenticated '
      'using ((select private.is_admin()))', target);
    execute format(
      'create policy "live session only" on public.%I as restrictive for all to authenticated '
      'using ((select private.session_is_live())) with check ((select private.session_is_live()))',
      target);
  end loop;
end $$;

-- ----------------------------------------------------- The nine requirements

/*
 * What a lead still lacks, using the same keys as the on-screen checklist in
 * src/lib/validation/qualification.ts. A test holds the two together.
 */
create function private.qualification_missing(p_lead_id uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when l.business_name !~ '\S' then 'business' end,
    case when l.business_type is null then 'businessType' end,
    case when p.address !~ '\S' or l.address_confirmed_at is null then 'address' end,
    case when p.project_type is null then 'projectType' end,
    case when p.issue_date is null then 'issueDate' end,
    case when p.permit_number !~ '\S' then 'permitNumber' end,
    case when l.reason !~ '\S' or l.evidence_source = '' or l.evidence_detail !~ '\S'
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
    case when l.ask_for_title !~ '\S' then 'askFor' end
  ], null)
    from public.leads l
    join public.permits p on p.id = l.main_permit_id
   where l.id = p_lead_id;
$$;

-- ----------------------------------------------------- What can't be written

/* A qualified lead and its permits must agree, and the lead must still pass. */
create function private.assert_qualification(p_lead_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  lead public.leads;
begin
  select * into lead from public.leads l where l.id = p_lead_id;
  if not found then
    return;
  end if;
  if exists (
    select 1 from public.lead_permits lp join public.permits p on p.id = lp.permit_id
     where lp.lead_id = p_lead_id
       and (p.research_status = 'qualified') <> (lead.qualified_at is not null)
  ) then
    raise exception 'not_qualified' using errcode = 'check_violation';
  end if;
  -- A lead marked incorrect stays as it was, whatever it lacks now.
  if lead.qualified_at is not null and lead.invalidated_at is null
     and cardinality(private.qualification_missing(p_lead_id)) > 0 then
    raise exception 'not_qualified' using errcode = 'check_violation';
  end if;
end $$;

/* Checked when the transaction ends, so a change and its undoing can share one. */
create function private.check_qualification() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ids uuid[] := '{}';
  permit uuid;
  one uuid;
begin
  if tg_table_name = 'leads' then
    ids := array[new.id];
  elsif tg_table_name = 'permits' then
    permit := new.id;
  elsif tg_table_name = 'lead_permits' then
    if tg_op <> 'INSERT' then
      ids := ids || old.lead_id;
      permit := old.permit_id;
    end if;
    if tg_op <> 'DELETE' then
      ids := ids || new.lead_id;
      permit := new.permit_id;
    end if;
  else
    if tg_op <> 'INSERT' then ids := ids || old.lead_id; end if;
    if tg_op <> 'DELETE' then ids := ids || new.lead_id; end if;
  end if;

  if permit is not null then
    ids := ids || array(select lp.lead_id from public.lead_permits lp where lp.permit_id = permit);
    if exists (
      select 1 from public.permits p where p.id = permit and p.research_status = 'qualified'
    ) and not exists (
      select 1 from public.lead_permits lp join public.leads l on l.id = lp.lead_id
       where lp.permit_id = permit and l.qualified_at is not null
    ) then
      raise exception 'not_qualified' using errcode = 'check_violation';
    end if;
  end if;

  foreach one in array ids loop
    perform private.assert_qualification(one);
  end loop;
  return null;
end $$;

create constraint trigger permits_check_qualification
  after insert or update on public.permits
  deferrable initially deferred
  for each row execute function private.check_qualification();
create constraint trigger leads_check_qualification
  after insert or update on public.leads
  deferrable initially deferred
  for each row execute function private.check_qualification();
create constraint trigger lead_permits_check_qualification
  after insert or update or delete on public.lead_permits
  deferrable initially deferred
  for each row execute function private.check_qualification();
create constraint trigger lead_contacts_check_qualification
  after insert or update or delete on public.lead_contacts
  deferrable initially deferred
  for each row execute function private.check_qualification();

-- ------------------------------------------------------------------- Helpers

/* The permits that move together with this one: its lead's, or only itself. */
create function private.research_permits(p_permit_id uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select private.lead_permit_ids(lp.lead_id)
       from public.lead_permits lp where lp.permit_id = p_permit_id),
    array[p_permit_id]);
$$;

create function private.record_lead_event(
  p_lead_id uuid, p_permits uuid[], p_kind text, p_reason text
) returns void
language sql security definer set search_path = '' as $$
  insert into public.lead_events (lead_id, permit_ids, kind, reason, actor_id, actor_email, snapshot)
  values (
    p_lead_id, p_permits, p_kind, coalesce(p_reason, ''), auth.uid(),
    coalesce((select u.email from public.users u where u.id = auth.uid()), ''),
    coalesce((
      select jsonb_build_object(
        'businessName', l.business_name, 'businessType', l.business_type,
        'permitNumber', p.permit_number, 'address', p.address, 'city', p.city,
        'projectType', p.project_type, 'issueDate', p.issue_date,
        'reason', l.reason, 'evidenceSource', l.evidence_source,
        'evidenceDetail', l.evidence_detail, 'askForTitle', l.ask_for_title,
        'contacts', (
          select coalesce(jsonb_agg(jsonb_build_object(
                   'type', c.type, 'value', c.value, 'state', c.state, 'checkedAt', c.checked_at)
                   order by c.type), '[]')
            from public.lead_contacts c where c.lead_id = l.id))
        from public.leads l join public.permits p on p.id = l.main_permit_id
       where l.id = p_lead_id), '{}')
  );
$$;

/*
 * Takes the permits' row locks before the lead's, as saving research does, and
 * returns the lead if the caller saw its latest version.
 */
create function private.claim_research(p_permit_id uuid, p_version timestamptz)
returns table (ok boolean, lead_id uuid, permits uuid[])
language plpgsql security definer set search_path = '' as $$
declare
  lead public.leads;
  ids uuid[];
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
  return query select
    case when lead.id is null then p_version is null
         else lead.updated_at is not distinct from p_version end,
    lead.id,
    private.research_permits(p_permit_id);
end $$;

-- ------------------------------------------------------------------ Qualify

/*
 * The one way to qualify a lead. Returns {"status"}: qualified, stale, locked,
 * incomplete (with "missing") or duplicate (with "leadId").
 */
create function private.qualify_lead(p_lead_id uuid, p_version timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  lead public.leads;
  claim record;
  missing text[];
  other uuid;
begin
  if not private.is_admin() then
    raise exception 'Only admins can qualify leads' using errcode = 'insufficient_privilege';
  end if;
  select * into lead from public.leads l where l.id = p_lead_id;
  if not found then
    return jsonb_build_object('status', 'stale');
  end if;
  select * into claim from private.claim_research(lead.main_permit_id, p_version);
  if not claim.ok or claim.lead_id is distinct from p_lead_id then
    return jsonb_build_object('status', 'stale');
  end if;
  select * into lead from public.leads l where l.id = p_lead_id;
  if exists (
    select 1 from public.permits p
     where p.id = any (claim.permits)
       and (p.removed_at is not null or p.research_status not in ('new', 'in_research'))
  ) then
    return jsonb_build_object('status', 'locked');
  end if;

  -- Two qualifications of one business take turns.
  perform private.lock_business(lead.business_name);
  missing := private.qualification_missing(p_lead_id);
  if cardinality(missing) > 0 then
    return jsonb_build_object('status', 'incomplete', 'missing', to_jsonb(missing));
  end if;
  if private.is_duplicate_lead(p_lead_id) then
    select found.id into other
      from private.conflicting_leads(lead.business_name, claim.permits, p_lead_id) as found (id)
      join public.leads l on l.id = found.id
     order by l.qualified_at nulls last, l.created_at, l.id
     limit 1;
    return jsonb_build_object('status', 'duplicate', 'leadId', other);
  end if;

  update public.leads set qualified_at = now(), qualified_by = auth.uid() where id = p_lead_id;
  update public.permits set research_status = 'qualified' where id = any (claim.permits);
  perform private.record_lead_event(p_lead_id, claim.permits, 'qualified', '');
  return jsonb_build_object('status', 'qualified');
end $$;

-- ------------------------------------------------ Early Watch, Not relevant

/*
 * Sets a permit and anything grouped with it aside. p_values holds "reason" for
 * Not relevant, or "waitingReason", "estimatedOpening" and "recheckOn" for Early
 * Watch. Early Watch details can be saved again. Returns saved, stale or locked.
 */
create function private.set_research_aside(
  p_permit_id uuid, p_version timestamptz, p_status text, p_values jsonb
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  claim record;
  why text;
  recheck date;
begin
  select * into claim from private.claim_research(p_permit_id, p_version);
  if p_status is null or p_status not in ('early_watch', 'not_relevant') then
    raise exception 'Unknown status' using errcode = 'check_violation';
  end if;
  why := btrim(coalesce(
    p_values ->> case p_status when 'early_watch' then 'waitingReason' else 'reason' end, ''));
  if length(why) not between 1 and 500 then
    raise exception 'Give a reason of up to 500 characters' using errcode = 'check_violation';
  end if;
  if not claim.ok then
    return 'stale';
  end if;
  if exists (
    select 1 from public.permits p
     where p.id = any (claim.permits)
       and (p.removed_at is not null
            or p.research_status not in ('new', 'in_research', 'early_watch', 'not_relevant'))
  ) or not exists (select 1 from public.permits p where p.id = p_permit_id) then
    return 'locked';
  end if;

  delete from public.early_watch w where w.permit_id = any (claim.permits);
  if p_status = 'early_watch' then
    recheck := (p_values ->> 'recheckOn')::date;
    if recheck is null or recheck < (now() at time zone 'America/New_York')::date then
      raise exception 'Choose a date to check again, today or later' using errcode = 'check_violation';
    end if;
    insert into public.early_watch (permit_id, waiting_reason, estimated_opening, recheck_on, created_by)
    values (
      coalesce((select l.main_permit_id from public.leads l where l.id = claim.lead_id), p_permit_id),
      why, btrim(coalesce(p_values ->> 'estimatedOpening', '')), recheck, auth.uid());
  end if;

  update public.permits set research_status = p_status where id = any (claim.permits);
  update public.leads set updated_at = now() where id = claim.lead_id;
  perform private.record_lead_event(claim.lead_id, claim.permits, p_status, why);
  return 'saved';
end $$;

-- ------------------------------------------------------------------- Reopen

/*
 * Returns a qualified, Early Watch or Not relevant permit to research. A lead
 * that was qualified needs a reason and must be qualified again. Returns saved,
 * stale or locked.
 *
 * Once leads can be delivered (M11), a lead marked incorrect that was delivered
 * must be refused here.
 */
create function private.reopen_research(p_permit_id uuid, p_version timestamptz, p_reason text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  claim record;
  why text := btrim(coalesce(p_reason, ''));
  was_qualified boolean;
begin
  select * into claim from private.claim_research(p_permit_id, p_version);
  if length(why) > 500 then
    raise exception 'Give a reason of up to 500 characters' using errcode = 'check_violation';
  end if;
  if not claim.ok then
    return 'stale';
  end if;
  if not exists (
    select 1 from public.permits p
     where p.id = p_permit_id and p.research_status in ('qualified', 'early_watch', 'not_relevant')
  ) then
    return 'locked';
  end if;
  select exists (
    select 1 from public.leads l where l.id = claim.lead_id and l.qualified_at is not null
  ) into was_qualified;
  if was_qualified and why = '' then
    raise exception 'Give a reason of up to 500 characters' using errcode = 'check_violation';
  end if;

  delete from public.early_watch w where w.permit_id = any (claim.permits);
  update public.leads set
    updated_at = now(), qualified_at = null, qualified_by = null,
    invalidated_at = null, invalidated_by = null, invalidated_reason = ''
   where id = claim.lead_id;
  update public.permits set research_status = 'in_research' where id = any (claim.permits);
  perform private.record_lead_event(claim.lead_id, claim.permits, 'reopened', why);
  return 'saved';
end $$;

-- ---------------------------------------------------------------- Incorrect

/*
 * An admin found a qualified lead materially wrong. It stops counting for every
 * company; a customer's own dispute is a separate thing. Returns saved or stale.
 */
create function private.mark_lead_incorrect(p_lead_id uuid, p_version timestamptz, p_reason text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  lead public.leads := private.claim_lead(p_lead_id, p_version);
  why text := btrim(coalesce(p_reason, ''));
begin
  if length(why) not between 1 and 500 then
    raise exception 'Give a reason of up to 500 characters' using errcode = 'check_violation';
  end if;
  if lead.id is null or lead.qualified_at is null or lead.invalidated_at is not null then
    return 'stale';
  end if;
  update public.leads set
    invalidated_at = now(), invalidated_by = auth.uid(), invalidated_reason = why
   where id = p_lead_id;
  perform private.record_lead_event(
    p_lead_id, private.lead_permit_ids(p_lead_id), 'marked_incorrect', why);
  return 'saved';
end $$;

-- ------------------------------------------------------------- Corrections

/*
 * A correction that leaves a qualified lead short of the nine returns it to
 * research. Named to run after permits_correction_clears_research.
 */
create function private.correction_returns_lead() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  affected uuid;
  missing text[];
  ids uuid[];
begin
  select l.id into affected
    from public.lead_permits lp join public.leads l on l.id = lp.lead_id
   where lp.permit_id = new.id and l.qualified_at is not null and l.invalidated_at is null;
  if affected is null then
    return null;
  end if;
  missing := private.qualification_missing(affected);
  if cardinality(missing) = 0 then
    return null;
  end if;

  ids := private.lead_permit_ids(affected);
  update public.leads set qualified_at = null, qualified_by = null where id = affected;
  update public.permits set research_status = 'in_research' where id = any (ids);
  perform private.record_lead_event(
    affected, ids, 'returned_by_correction',
    coalesce(current_setting('app.change_reason', true), ''));
  return null;
end $$;

create trigger permits_correction_returns_lead
  after update of address, city, description, project_type, issue_date, permit_number
  on public.permits
  for each row execute function private.correction_returns_lead();

-- ----------------------------------------------- Grouping, after the status

/*
 * As before, except that a permit may join a lead in any state and takes that
 * state: the same business at the same location is one lead.
 */
create or replace function private.attach_permit(p_lead_id uuid, p_version timestamptz, p_permit_id uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  lead public.leads := private.claim_lead(p_lead_id, p_version);
  permit public.permits;
  status text;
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

  select p.research_status into status from public.permits p where p.id = lead.main_permit_id;
  begin
    insert into public.lead_permits (permit_id, lead_id, added_by)
    values (p_permit_id, p_lead_id, auth.uid());
    update public.permits set research_status = status where id = p_permit_id;
  exception when unique_violation then
    return 'duplicate';
  end;
  update public.leads set updated_at = now() where id = p_lead_id;
  return 'saved';
end $$;

/* As before, but only while the lead is being researched. */
create or replace function private.detach_permit(p_lead_id uuid, p_version timestamptz, p_permit_id uuid)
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
  if not exists (
    select 1 from public.permits p
     where p.id = lead.main_permit_id and p.research_status in ('new', 'in_research')
  ) then
    return 'locked';
  end if;
  delete from public.lead_permits where lead_id = p_lead_id and permit_id = p_permit_id;
  update public.leads set updated_at = now() where id = p_lead_id;
  return 'saved';
end $$;

/* As before, but only while the lead is being researched. */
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
  if not exists (
    select 1 from public.permits p
     where p.id = lead.main_permit_id and p.research_status in ('new', 'in_research')
  ) then
    return 'locked';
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

-- ------------------------------------------------------------------ Wrappers

create function public.qualify_lead(p_lead_id uuid, p_version timestamptz)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.qualify_lead(p_lead_id, p_version);
$$;
create function public.set_research_aside(
  p_permit_id uuid, p_version timestamptz, p_status text, p_values jsonb
) returns text language sql security invoker set search_path = '' as $$
  select private.set_research_aside(p_permit_id, p_version, p_status, p_values);
$$;
create function public.reopen_research(p_permit_id uuid, p_version timestamptz, p_reason text)
returns text language sql security invoker set search_path = '' as $$
  select private.reopen_research(p_permit_id, p_version, p_reason);
$$;
create function public.mark_lead_incorrect(p_lead_id uuid, p_version timestamptz, p_reason text)
returns text language sql security invoker set search_path = '' as $$
  select private.mark_lead_incorrect(p_lead_id, p_version, p_reason);
$$;

revoke execute on function
  private.qualification_missing(uuid), private.assert_qualification(uuid),
  private.check_qualification(), private.research_permits(uuid),
  private.record_lead_event(uuid, uuid[], text, text),
  private.claim_research(uuid, timestamptz), private.correction_returns_lead(),
  private.qualify_lead(uuid, timestamptz),
  private.set_research_aside(uuid, timestamptz, text, jsonb),
  private.reopen_research(uuid, timestamptz, text),
  private.mark_lead_incorrect(uuid, timestamptz, text),
  public.qualify_lead(uuid, timestamptz),
  public.set_research_aside(uuid, timestamptz, text, jsonb),
  public.reopen_research(uuid, timestamptz, text),
  public.mark_lead_incorrect(uuid, timestamptz, text)
from public, anon;

grant execute on function
  private.qualify_lead(uuid, timestamptz),
  private.set_research_aside(uuid, timestamptz, text, jsonb),
  private.reopen_research(uuid, timestamptz, text),
  private.mark_lead_incorrect(uuid, timestamptz, text),
  public.qualify_lead(uuid, timestamptz),
  public.set_research_aside(uuid, timestamptz, text, jsonb),
  public.reopen_research(uuid, timestamptz, text),
  public.mark_lead_incorrect(uuid, timestamptz, text)
to authenticated;
