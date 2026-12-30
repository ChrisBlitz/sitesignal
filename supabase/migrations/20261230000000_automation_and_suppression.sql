-- M31. Adds a research source and a pipeline stage, and keeps "do not contact"
-- permanently. No qualification, matching, guarantee or billing rule changes,
-- and no existing row is altered.

-- ------------------------------------------- A business's own website as a source

alter table public.source_snapshots drop constraint source_snapshots_provider_check;
alter table public.source_snapshots add constraint source_snapshots_provider_check
  check (provider in ('overture', 'nppes', 'loudoun', 'website'));
alter table public.source_listings drop constraint source_listings_provider_check;
alter table public.source_listings add constraint source_listings_provider_check
  check (provider in ('overture', 'nppes', 'loudoun', 'website'));

-- ------------------------------------------------ Checking subscriptions daily

alter table public.pipeline_steps drop constraint pipeline_steps_stage_check;
alter table public.pipeline_steps add constraint pipeline_steps_stage_check
  check (stage in ('collect', 'research', 'evaluate', 'match', 'billing', 'reports'));

-- ------------------------------------------------------------- Do not contact

/*
 * A phone or email that must never be contacted. Held as a hash, so the list
 * holds no readable contact details; it outlives the contact, the business and
 * any account. Nothing removes an entry. Any future outreach must call
 * is_suppressed before every send and every follow-up.
 */
create table public.contact_suppressions (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('phone', 'email')),
  value_hash text not null check (value_hash ~ '^[0-9a-f]{64}$'),
  reason text not null default '' check (length(reason) <= 500),
  created_at timestamptz not null default clock_timestamp(),
  created_by uuid,
  unique (kind, value_hash)
);
alter table public.contact_suppressions enable row level security;
revoke all on public.contact_suppressions from anon, authenticated;
grant select on public.contact_suppressions to authenticated;
create policy "Admins read suppressions" on public.contact_suppressions
  for select to authenticated using (private.is_admin() and private.session_is_live());
create policy "live session only" on public.contact_suppressions as restrictive for all to authenticated
  using ((select private.session_is_live())) with check ((select private.session_is_live()));

/* The same number or address however it is written. Empty when there is neither. */
create function private.suppression_hash(p_kind text, p_value text) returns text
language sql immutable set search_path = '' as $$
  select case
    when v = '' then ''
    else encode(sha256(convert_to(v, 'utf8')), 'hex')
  end
  from (select case p_kind
    -- The last ten digits, without any extension.
    when 'phone' then right(regexp_replace(
      regexp_replace(coalesce(p_value, ''), '(ext\.?|extension|x)\s*\d+\s*$', '', 'i'), '\D', '', 'g'), 10)
    when 'email' then lower(btrim(coalesce(p_value, '')))
    else ''
  end as v) as normal;
$$;

create function private.suppress_flagged_contact() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.flag = 'do_not_contact' and new.kind in ('phone', 'email')
     and private.suppression_hash(new.kind, new.value) <> '' then
    insert into public.contact_suppressions (kind, value_hash, reason, created_by)
    values (new.kind, private.suppression_hash(new.kind, new.value), new.flag_reason, auth.uid())
    on conflict (kind, value_hash) do nothing;
  end if;
  return new;
end $$;
create trigger business_contacts_suppress after insert or update on public.business_contacts
  for each row execute function private.suppress_flagged_contact();

insert into public.contact_suppressions (kind, value_hash, reason)
select distinct on (c.kind, private.suppression_hash(c.kind, c.value))
       c.kind, private.suppression_hash(c.kind, c.value), c.flag_reason
  from public.business_contacts c
 where c.flag = 'do_not_contact' and c.kind in ('phone', 'email')
   and private.suppression_hash(c.kind, c.value) <> ''
on conflict (kind, value_hash) do nothing;

create function private.is_suppressed(p_kind text, p_value text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(auth.role(), '') = 'service_role'
          or (private.is_admin() and private.session_is_live())) then
    raise exception 'Only admins can check this' using errcode = 'insufficient_privilege';
  end if;
  return exists (
    select 1 from public.contact_suppressions s
     where s.kind = p_kind and s.value_hash = private.suppression_hash(p_kind, p_value));
end $$;

create function public.is_suppressed(p_kind text, p_value text) returns boolean
language sql stable security invoker set search_path = '' as $$
  select private.is_suppressed(p_kind, p_value);
$$;

revoke execute on function
  private.suppression_hash(text, text),
  private.suppress_flagged_contact(), private.is_suppressed(text, text), public.is_suppressed(text, text)
from public, anon, authenticated;
grant execute on function private.is_suppressed(text, text), public.is_suppressed(text, text)
  to authenticated, service_role;
