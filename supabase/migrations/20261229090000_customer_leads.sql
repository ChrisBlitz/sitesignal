-- M12: a company reads the leads that were sent to it, and nothing else.
--
-- Customers get no access to the lead or assignment tables. One function returns
-- their own company's sent copies, exactly as sent. A block does not remove that
-- access.
--
-- Nothing here changes or deletes existing rows.

/*
 * As before, with three things a customer is shown: the permit's description,
 * when the reason was confirmed and when the lead was approved. Copies already
 * written are not touched.
 */
create or replace function private.lead_as_sent(p_lead_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'businessName', l.business_name, 'businessType', l.business_type,
    'permitNumber', p.permit_number, 'authority', i.name, 'sourceUrl', p.source_url,
    'address', p.address, 'city', p.city, 'county', c.name, 'state', c.state,
    'projectType', p.project_type, 'issueDate', p.issue_date, 'description', p.description,
    'reason', l.reason, 'evidenceSource', l.evidence_source,
    'evidenceDetail', l.evidence_detail, 'evidenceConfirmedAt', l.evidence_confirmed_at,
    'reviewedAt', l.qualified_at, 'askForTitle', l.ask_for_title,
    'details', l.details,
    'contacts', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'type', k.type, 'value', k.value, 'checkedAt', k.checked_at) order by k.type), '[]')
        from public.lead_contacts k where k.lead_id = l.id and k.state = 'verified'))
    from public.leads l
    join public.permits p on p.id = l.main_permit_id
    join public.counties c on c.id = p.county_id
    join public.permit_authorities i on i.id = p.issuing_authority_id
   where l.id = p_lead_id;
$$;

/*
 * The signed-in company's sent leads. The company comes from who is signed in,
 * never from the caller. Who assigned them, the other companies and why a lead
 * was marked incorrect are not included.
 */
create function private.my_leads()
returns table (
  id uuid, delivered_at timestamptz, incorrect boolean,
  business_name text, business_type text, project_type text, city text, county text,
  permit_number text, issue_date date, has_phone boolean, has_email boolean, has_name boolean,
  search_text text, lead jsonb
)
language sql stable security definer set search_path = '' as $$
  select a.id, a.delivered_at, l.invalidated_at is not null,
         a.delivered ->> 'businessName', a.delivered ->> 'businessType',
         a.delivered ->> 'projectType', a.delivered ->> 'city', a.delivered ->> 'county',
         a.delivered ->> 'permitNumber', (a.delivered ->> 'issueDate')::date,
         a.delivered -> 'contacts' @> '[{"type": "phone"}]',
         a.delivered -> 'contacts' @> '[{"type": "email"}]',
         coalesce(a.delivered -> 'details' -> 'decisionMaker' ->> 'value', '') <> '',
         lower(concat_ws(' ', a.delivered ->> 'businessName', a.delivered ->> 'city',
                         a.delivered ->> 'permitNumber', a.delivered ->> 'address')),
         a.delivered
    from public.lead_assignments a
    join public.leads l on l.id = a.lead_id
   where a.delivered_at is not null
     and a.company_id in (select private.my_company_ids())
     and private.session_is_live();
$$;

create function public.my_leads()
returns table (
  id uuid, delivered_at timestamptz, incorrect boolean,
  business_name text, business_type text, project_type text, city text, county text,
  permit_number text, issue_date date, has_phone boolean, has_email boolean, has_name boolean,
  search_text text, lead jsonb
)
language sql stable security invoker set search_path = '' as $$
  select * from private.my_leads();
$$;

revoke execute on function private.my_leads(), public.my_leads() from public, anon;
grant execute on function private.my_leads(), public.my_leads() to authenticated;
