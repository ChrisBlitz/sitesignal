-- M16: what a customer is shown about their reports and subscription.
--
-- Reports and subscriptions stay readable by admins only. These two functions
-- hand a signed-in user their own company's figures and nothing else: no email
-- address, provider id, admin name or send error.
--
-- Nothing here changes or deletes existing rows.

/*
 * The caller's company's subscription and current period. No row for a user
 * with no company. The leads are the ones my_leads() returns.
 */
create function private.my_overview()
returns table (
  anchor_date date, access text, canceled boolean, paid_through timestamptz,
  reports_sent int, delivered_leads int
)
language sql stable security definer set search_path = '' as $$
  select s.anchor_date, private.subscription_access(c.id, now()),
         coalesce(s.status = 'canceled', false), s.paid_through,
         coalesce(g.reports_sent, 0), coalesce(g.delivered_leads, 0)
    from public.companies c
    left join public.company_subscriptions s on s.company_id = c.id
    left join lateral private.period_progress(c.id, now()) g on true
   where c.id in (select private.my_company_ids())
     and private.session_is_live();
$$;

/*
 * Every report sent to the caller's company. A report belongs to the billing
 * period in which it was confirmed sent, and is numbered within it. The total is
 * what counts for that period today.
 */
create function private.my_reports()
returns table (
  id uuid, sent_at timestamptz, number int, period_starts_on date, period_next_starts_on date,
  intro text, assignment_ids uuid[], period_leads int
)
language sql stable security definer set search_path = '' as $$
  with sent as (
    select s.id, s.company_id, s.sent_at, s.intro,
           coalesce(b.starts_on, s.period_starts_on) as starts_on,
           coalesce(b.next_starts_on, s.period_next_starts_on) as next_starts_on
      from public.report_sends s
      left join public.company_subscriptions c on c.company_id = s.company_id
      left join lateral private.billing_period(c.anchor_date, s.sent_at) b on true
     where s.status = 'sent'
       and s.company_id in (select private.my_company_ids())
       and private.session_is_live()
  )
  select r.id, r.sent_at,
         (row_number() over (partition by r.starts_on order by r.sent_at, r.id))::int,
         r.starts_on, r.next_starts_on, r.intro,
         array(select i.assignment_id
                 from public.report_send_items i
                 join public.lead_assignments a on a.id = i.assignment_id
                where i.send_id = r.id
                order by a.assigned_at, a.id),
         coalesce((select p.delivered_leads
                     from private.period_progress(r.company_id, r.sent_at) p), 0)
    from sent r
   order by r.sent_at desc, r.id;
$$;

create function public.my_overview()
returns table (
  anchor_date date, access text, canceled boolean, paid_through timestamptz,
  reports_sent int, delivered_leads int
)
language sql stable security invoker set search_path = '' as $$
  select * from private.my_overview();
$$;
create function public.my_reports()
returns table (
  id uuid, sent_at timestamptz, number int, period_starts_on date, period_next_starts_on date,
  intro text, assignment_ids uuid[], period_leads int
)
language sql stable security invoker set search_path = '' as $$
  select * from private.my_reports();
$$;

revoke execute on function
  private.my_overview(), private.my_reports(), public.my_overview(), public.my_reports()
from public, anon;
grant execute on function
  private.my_overview(), private.my_reports(), public.my_overview(), public.my_reports()
to authenticated;
