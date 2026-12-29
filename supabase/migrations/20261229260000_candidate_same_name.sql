-- M27: a business typed by name was never compared with those already listed for
-- the permit, so one business could be added twice. Existing rows are left as
-- they are; "Same business" joins them.

create or replace function private.add_business_candidate(p_permit_id uuid, p_business_id uuid, p_values jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  target uuid := p_business_id;
  candidate uuid;
  chosen_role text := coalesce(p_values ->> 'role', 'unknown');
begin
  perform private.require_identity_admin();
  perform 1 from public.permits p where p.id = p_permit_id and p.removed_at is null for share;
  if not found then
    return jsonb_build_object('status', 'removed');
  end if;

  -- The same name typed again, "and" for "&" included, is the one already listed.
  if target is null and exists (
    select 1 from public.business_candidates c
     where c.permit_id = p_permit_id and private.business_has_name(c.business_id, p_values ->> 'name')
  ) then
    return jsonb_build_object('status', 'exists');
  end if;

  if target is null then
    insert into public.businesses (name, legal_name, other_names, website, created_by)
    values (
      btrim(regexp_replace(p_values ->> 'name', '\s+', ' ', 'g')),
      btrim(coalesce(p_values ->> 'legalName', '')),
      array(select jsonb_array_elements_text(coalesce(p_values -> 'otherNames', '[]'))),
      btrim(coalesce(p_values ->> 'website', '')),
      auth.uid()
    ) returning id into target;
    perform private.log_identity('business_added', target, null, p_permit_id);
  elsif not exists (select 1 from public.businesses b where b.id = target and b.merged_into_id is null) then
    return jsonb_build_object('status', 'stale');
  end if;

  insert into public.business_candidates (permit_id, business_id, role, created_by)
  values (p_permit_id, target, chosen_role, auth.uid())
  on conflict (permit_id, business_id) do nothing
  returning id into candidate;
  if candidate is null then
    return jsonb_build_object('status', 'exists');
  end if;
  perform private.log_identity('candidate_added', target, candidate, p_permit_id, '',
    jsonb_build_object('role', chosen_role));
  return jsonb_build_object('status', 'saved', 'candidateId', candidate);
end $$;
