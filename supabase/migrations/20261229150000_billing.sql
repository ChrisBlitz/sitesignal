-- M17: billing and subscriptions.
--
-- What a company has paid for is kept as one row per invoice, with Stripe's exact
-- start and end. Access, the current period and the guarantee count come from
-- those rows, so nothing stays "active" just because a notification went missing.
--
-- Only the app can write them: each write carries a proof made with a secret no
-- signed-in user holds. The app has checked with Stripe before it makes one.
--
-- Nothing here changes or deletes existing rows.

-- ------------------------------------------------------------------- Records

-- No foreign key to companies: money records outlive what they describe.
create table public.billing_periods (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  stripe_invoice_id text unique,
  stripe_subscription_id text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  -- The price of the period: the first month's or the usual one.
  plan_cents int not null check (plan_cents in (9900, 15000)),
  charged_cents int not null default 0 check (charged_cents >= 0),
  refunded_cents int not null default 0 check (refunded_cents >= 0),
  status text not null check (status in ('open', 'paid', 'void')),
  paid_at timestamptz,
  payment_intent_id text,
  -- When Stripe was asked. Older news never replaces newer.
  as_of timestamptz not null default clock_timestamp(),
  created_at timestamptz not null default clock_timestamp(),
  constraint billing_periods_order check (ends_at > starts_at)
);
create index billing_periods_company_idx on public.billing_periods (company_id, starts_at desc);

alter table public.company_subscriptions
  add column stripe_subscription_id text,
  add column cancel_at timestamptz,
  add column card_brand text check (card_brand is null or length(card_brand) <= 40),
  add column card_last4 text check (card_last4 is null or length(card_last4) <= 4),
  add column card_exp_month int,
  add column card_exp_year int,
  add column as_of timestamptz;

create table public.stripe_events (
  event_id text primary key check (length(event_id) <= 200),
  type text not null check (length(type) <= 100),
  received_at timestamptz not null default clock_timestamp()
);

-- Things an admin has to look at. Nothing acts on them by itself.
create table public.billing_flags (
  id bigint generated always as identity primary key,
  company_id uuid not null,
  kind text not null check (kind in ('dispute', 'second_subscription', 'unexpected_amount')),
  ref text not null check (length(ref) <= 200),
  detail text not null default '' check (length(detail) <= 500),
  at timestamptz not null default clock_timestamp(),
  unique (company_id, kind, ref)
);

grant select on public.billing_periods, public.stripe_events, public.billing_flags
  to authenticated;
grant select, insert, update, delete
  on public.billing_periods, public.stripe_events, public.billing_flags to service_role;

alter table public.billing_periods enable row level security;
alter table public.stripe_events enable row level security;
alter table public.billing_flags enable row level security;
revoke all on public.billing_periods, public.stripe_events, public.billing_flags from anon;

create policy "admins read" on public.billing_periods
  for select to authenticated using (private.is_admin());
create policy "members read their own" on public.billing_periods
  for select to authenticated using (company_id in (select private.my_company_ids()));
create policy "admins read" on public.stripe_events
  for select to authenticated using (private.is_admin());
create policy "admins read" on public.billing_flags
  for select to authenticated using (private.is_admin());
do $$
declare
  target text;
begin
  foreach target in array array['billing_periods', 'stripe_events', 'billing_flags'] loop
    execute format(
      'create policy "live session only" on public.%I as restrictive for all to authenticated
         using ((select private.session_is_live())) with check ((select private.session_is_live()))',
      target);
  end loop;
end $$;

-- ------------------------------------------------------------- What is paid for

/*
 * active: a paid period covers now. grace: the renewal covering now is unpaid,
 * for up to 7 days after it started (New York days). paused: unpaid for longer.
 * none: anything else, including a first payment that never went through.
 */
create or replace function private.subscription_access(p_company_id uuid, p_now timestamptz)
returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (
      select 1 from public.billing_periods p
       where p.company_id = p_company_id and p.status = 'paid'
         and p.starts_at <= p_now and p.ends_at > p_now) then 'active'
    else coalesce((
      select case
          when (p_now at time zone 'America/New_York')::date
               <= (p.starts_at at time zone 'America/New_York')::date + 7 then 'grace'
          else 'paused'
        end
        from public.billing_periods p
       where p.company_id = p_company_id and p.status = 'open'
         and p.starts_at <= p_now and p.ends_at > p_now
         -- Only a renewal: there was an earlier paid period of this subscription.
         and exists (
           select 1 from public.billing_periods e
            where e.company_id = p.company_id and e.status = 'paid'
              and e.stripe_subscription_id is not distinct from p.stripe_subscription_id
              and e.starts_at < p.starts_at)
       order by p.starts_at desc limit 1), 'none')
  end;
$$;

/* The billing period holding p_at. A paid one wins over an unpaid one. */
create function private.current_period(p_company_id uuid, p_at timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.starts_at, p.ends_at from public.billing_periods p
   where p.company_id = p_company_id and p.status <> 'void'
     and p.starts_at <= p_at and p.ends_at > p_at
   order by (p.status = 'paid') desc, p.starts_at desc
   limit 1;
$$;

/* As before, counted within the period that was billed. */
create or replace function private.period_progress(p_company_id uuid, p_now timestamptz)
returns table (reports_sent int, delivered_leads int, days_left int)
language sql stable security definer set search_path = '' as $$
  with period as (select * from private.current_period(p_company_id, p_now))
  select count(distinct a.delivered_at)::int,
         count(a.id) filter (where l.invalidated_at is null and not exists (
           select 1 from public.lead_disputes d
            where d.assignment_id = a.id and d.outcome = 'confirmed'))::int,
         (select (p.ends_at at time zone 'America/New_York')::date
                 - (p_now at time zone 'America/New_York')::date from period p)
    from period p
    join public.lead_assignments a
      on a.company_id = p_company_id
     and a.delivered_at >= p.starts_at and a.delivered_at < p.ends_at
    join public.leads l on l.id = a.lead_id;
$$;

create or replace function private.begin_report_send(
  p_company_id uuid, p_fingerprint text, p_subject text, p_html text, p_text text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  draft jsonb;
  period record;
  progress record;
  ready int;
  new_id uuid;
begin
  perform private.require_admin();
  -- Leads, then the company: the order assigning takes. A correction or a
  -- settings change waits until this is written down.
  perform 1 from public.leads l
    where l.id in (select a.lead_id from public.lead_assignments a
                    where a.company_id = p_company_id and a.delivered_at is null)
    order by l.id for share;
  perform 1 from public.companies c where c.id = p_company_id for no key update;
  if not found then
    return jsonb_build_object('result', 'gone');
  end if;
  if exists (
    select 1 from public.report_sends s where s.company_id = p_company_id and s.status = 'sending'
  ) then
    return jsonb_build_object('result', 'in_flight');
  end if;

  select (b.starts_at at time zone 'America/New_York')::date as starts_on,
         (b.ends_at at time zone 'America/New_York')::date as next_starts_on into period
    from private.current_period(p_company_id, clock_timestamp()) b;
  select * into progress from private.period_progress(p_company_id, clock_timestamp());
  if period.starts_on is null
     or private.subscription_access(p_company_id, clock_timestamp()) not in ('active', 'grace')
     or coalesce(progress.reports_sent, 0) >= 3
     or (progress.reports_sent = 2 and progress.delivered_leads >= 6) then
    return jsonb_build_object('result', 'not_due');
  end if;

  draft := private.report_draft(p_company_id);
  select count(*) into ready from jsonb_array_elements(draft -> 'items') item
   where item ->> 'problem' is null;
  if ready = 0 then
    return jsonb_build_object('result', 'nothing');
  end if;
  if private.is_blank(draft ->> 'recipientEmail') then
    return jsonb_build_object('result', 'no_recipient');
  end if;
  if draft ->> 'fingerprint' is distinct from p_fingerprint then
    return jsonb_build_object('result', 'changed');
  end if;

  insert into public.report_sends (
    company_id, period_starts_on, period_next_starts_on, number, lead_count, recipient_email,
    subject, html, body_text, intro, created_by, created_by_email)
  values (
    p_company_id, period.starts_on, period.next_starts_on,
    coalesce(progress.reports_sent, 0) + 1, ready, draft ->> 'recipientEmail',
    p_subject, p_html, p_text, nullif(draft ->> 'intro', ''), auth.uid(),
    coalesce((select u.email from public.users u where u.id = auth.uid()), ''))
  returning id into new_id;
  insert into public.report_send_items (send_id, assignment_id, lead_id, lead)
  select new_id, (item ->> 'assignmentId')::uuid, (item ->> 'leadId')::uuid, item -> 'lead'
    from jsonb_array_elements(draft -> 'items') item
   where item ->> 'problem' is null;
  return jsonb_build_object('result', 'started', 'id', new_id);
end $$;

-- ------------------------------------------------- What the app records

create table private.billing_secret (
  one boolean primary key default true check (one),
  secret text not null
);
alter table private.billing_secret enable row level security;
revoke all on private.billing_secret from public, anon, authenticated, service_role;

/* The same value as BILLING_SECRET, stored once with scripts/set-email-secrets.mjs. */
create function private.set_billing_secret(p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_secret is null or length(p_secret) < 32 then
    raise exception 'Use at least 32 characters' using errcode = 'check_violation';
  end if;
  insert into private.billing_secret (secret) values (p_secret)
  on conflict (one) do update set secret = excluded.secret;
end $$;

/*
 * Records what Stripe says about one company. p_payload is JSON; p_proof is its
 * HMAC. The result is saved (with whether the company is blocked), gone,
 * not_set_up or bad_proof. Repeating a write, or writing older news, changes
 * nothing.
 */
create function private.record_billing(p_payload text, p_proof text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  signing text;
  body jsonb;
  company public.companies;
  customer text;
  asked timestamptz;
  subscription jsonb;
  item jsonb;
begin
  select s.secret into signing from private.billing_secret s;
  if signing is null then
    return jsonb_build_object('result', 'not_set_up');
  end if;
  if p_payload is null or length(p_payload) > 100000 or p_proof is distinct from encode(
    extensions.hmac(convert_to(p_payload, 'UTF8'), convert_to(signing, 'UTF8'), 'sha256'), 'hex')
  then
    return jsonb_build_object('result', 'bad_proof');
  end if;
  body := p_payload::jsonb;
  asked := (body ->> 'asOf')::timestamptz;
  -- A proof is good for a few minutes, so an old write can't be played back.
  if asked is null or abs(extract(epoch from clock_timestamp() - asked)) > 300 then
    return jsonb_build_object('result', 'bad_proof');
  end if;
  customer := body ->> 'customerId';
  if private.is_blank(customer) then
    raise exception 'A customer is needed' using errcode = 'check_violation';
  end if;

  select * into company from public.companies c
   where c.id = (body ->> 'companyId')::uuid for no key update;
  if not found then
    return jsonb_build_object('result', 'gone');
  end if;
  if company.stripe_customer_id is null then
    update public.companies set stripe_customer_id = customer where id = company.id;
  elsif company.stripe_customer_id <> customer then
    raise exception 'This company has a different customer' using errcode = 'check_violation';
  end if;

  if body ->> 'eventId' is not null then
    insert into public.stripe_events (event_id, type)
    values (body ->> 'eventId', coalesce(body ->> 'eventType', ''))
    on conflict do nothing;
  end if;

  for item in select * from jsonb_array_elements(coalesce(body -> 'periods', '[]')) loop
    if exists (
      select 1 from public.billing_periods p
       where p.stripe_invoice_id = item ->> 'invoiceId' and p.company_id <> company.id
    ) then
      raise exception 'That invoice belongs to another company' using errcode = 'check_violation';
    end if;
    insert into public.billing_periods as p (
      company_id, stripe_invoice_id, stripe_subscription_id, starts_at, ends_at, plan_cents,
      charged_cents, refunded_cents, status, paid_at, payment_intent_id, as_of)
    values (
      company.id, item ->> 'invoiceId', item ->> 'subscriptionId',
      (item ->> 'startsAt')::timestamptz, (item ->> 'endsAt')::timestamptz,
      (item ->> 'planCents')::int, (item ->> 'chargedCents')::int,
      (item ->> 'refundedCents')::int, item ->> 'status', (item ->> 'paidAt')::timestamptz,
      item ->> 'paymentIntentId', asked)
    on conflict (stripe_invoice_id) do update set
      starts_at = excluded.starts_at, ends_at = excluded.ends_at,
      plan_cents = excluded.plan_cents, charged_cents = excluded.charged_cents,
      refunded_cents = greatest(p.refunded_cents, excluded.refunded_cents),
      status = excluded.status, paid_at = excluded.paid_at,
      payment_intent_id = excluded.payment_intent_id, as_of = excluded.as_of
    -- Paid and void are final.
    where excluded.as_of >= p.as_of and (p.status = 'open' or excluded.status = p.status);

    if item ->> 'status' = 'paid' and (item ->> 'chargedCents')::int <> (item ->> 'planCents')::int
    then
      insert into public.billing_flags (company_id, kind, ref, detail)
      values (company.id, 'unexpected_amount', item ->> 'invoiceId',
              format('Charged %s cents for a %s cent period', item ->> 'chargedCents',
                     item ->> 'planCents'))
      on conflict do nothing;
    end if;
  end loop;

  subscription := body -> 'subscription';
  if jsonb_typeof(subscription) = 'object' then
    insert into public.company_subscriptions as s (
      company_id, status, anchor_date, paid_through, stripe_subscription_id, cancel_at,
      card_brand, card_last4, card_exp_month, card_exp_year, as_of)
    values (
      company.id, subscription ->> 'status', (subscription ->> 'anchorDate')::date,
      -- Where the last paid period ends.
      coalesce((select max(p.ends_at) from public.billing_periods p
                 where p.company_id = company.id and p.status = 'paid'), asked),
      subscription ->> 'id', (subscription ->> 'cancelAt')::timestamptz,
      subscription -> 'card' ->> 'brand', subscription -> 'card' ->> 'last4',
      (subscription -> 'card' ->> 'expMonth')::int, (subscription -> 'card' ->> 'expYear')::int,
      asked)
    on conflict (company_id) do update set
      status = excluded.status, anchor_date = excluded.anchor_date,
      paid_through = excluded.paid_through, past_due_since = null,
      stripe_subscription_id = excluded.stripe_subscription_id, cancel_at = excluded.cancel_at,
      card_brand = excluded.card_brand, card_last4 = excluded.card_last4,
      card_exp_month = excluded.card_exp_month, card_exp_year = excluded.card_exp_year,
      as_of = excluded.as_of
    where s.as_of is null or excluded.as_of >= s.as_of;
  end if;

  for item in select * from jsonb_array_elements(coalesce(body -> 'flags', '[]')) loop
    insert into public.billing_flags (company_id, kind, ref, detail)
    values (company.id, item ->> 'kind', item ->> 'ref', left(coalesce(item ->> 'detail', ''), 500))
    on conflict do nothing;
  end loop;

  return jsonb_build_object('result', 'saved', 'blocked', company.blocked_at is not null);
end $$;

create function public.set_billing_secret(p_secret text) returns void
language sql security invoker set search_path = '' as $$
  select private.set_billing_secret(p_secret);
$$;
create function public.record_billing(p_payload text, p_proof text) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.record_billing(p_payload, p_proof);
$$;

-- ------------------------------------------------------------- What is shown

drop function public.report_companies(uuid);
drop function private.report_companies(uuid);
create function private.report_companies(p_company_id uuid)
returns table (
  company_id uuid, name text, recipient_name text, recipient_email text,
  period_starts_at timestamptz, period_ends_at timestamptz,
  access text, blocked boolean, onboarded boolean, reports_sent int, delivered_leads int,
  ready_leads int, held_leads int
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query
  select c.id, c.name, coalesce(u.name, ''), coalesce(u.email, ''), b.starts_at, b.ends_at,
         private.subscription_access(c.id, now()),
         c.blocked_at is not null, c.onboarded_at is not null,
         coalesce(g.reports_sent, 0), coalesce(g.delivered_leads, 0),
         w.ready, w.held
    from public.companies c
    left join lateral private.current_period(c.id, now()) b on true
    -- One user per company for now.
    left join lateral (
      select p.name, p.email from public.company_memberships m
        join public.users p on p.id = m.user_id
       where m.company_id = c.id order by p.email limit 1
    ) u on true
    left join lateral private.period_progress(c.id, now()) g on true
    cross join lateral (
      select count(*) filter (where h.problem is null)::int as ready,
             count(*) filter (where h.problem is not null)::int as held
        from (
          select coalesce(private.lead_problem(a.lead_id),
                          private.company_problem(a.lead_id, c.id, now())) as problem
            from public.lead_assignments a
           where a.company_id = c.id and a.delivered_at is null and not private.in_flight(a.id)
        ) h
    ) w
   where case when p_company_id is null then exists (
     select 1 from public.billing_periods x where x.company_id = c.id) else c.id = p_company_id end
   order by lower(c.name), c.id;
end $$;

create function public.report_companies(p_company_id uuid default null)
returns table (
  company_id uuid, name text, recipient_name text, recipient_email text, period_starts_at timestamptz, period_ends_at timestamptz,
  access text, blocked boolean, onboarded boolean, reports_sent int, delivered_leads int,
  ready_leads int, held_leads int
)
language sql stable security invoker set search_path = '' as $$
  select * from private.report_companies(p_company_id);
$$;

drop function public.my_overview();
drop function private.my_overview();

/*
 * The caller's company: its access, current period, what has been sent in it,
 * and what Stripe last said about the subscription.
 */
create function private.my_overview()
returns table (
  access text, period_starts_at timestamptz, period_ends_at timestamptz, reports_sent int,
  delivered_leads int, status text, cancel_at timestamptz, card_brand text, card_last4 text,
  card_exp_month int, card_exp_year int
)
language sql stable security definer set search_path = '' as $$
  select private.subscription_access(c.id, now()), b.starts_at, b.ends_at,
         coalesce(g.reports_sent, 0), coalesce(g.delivered_leads, 0), s.status, s.cancel_at,
         s.card_brand, s.card_last4, s.card_exp_month, s.card_exp_year
    from public.companies c
    left join public.company_subscriptions s on s.company_id = c.id
    left join lateral private.current_period(c.id, now()) b on true
    left join lateral private.period_progress(c.id, now()) g on true
   where c.id in (select private.my_company_ids())
     and private.session_is_live();
$$;
create function public.my_overview()
returns table (
  access text, period_starts_at timestamptz, period_ends_at timestamptz, reports_sent int,
  delivered_leads int, status text, cancel_at timestamptz, card_brand text, card_last4 text,
  card_exp_month int, card_exp_year int
)
language sql stable security invoker set search_path = '' as $$
  select * from private.my_overview();
$$;

create or replace function private.my_reports()
returns table (
  id uuid, sent_at timestamptz, number int, period_starts_on date, period_next_starts_on date,
  intro text, assignment_ids uuid[], period_leads int
)
language sql stable security definer set search_path = '' as $$
  with sent as (
    select s.id, s.company_id, s.sent_at, s.intro,
           coalesce((b.starts_at at time zone 'America/New_York')::date, s.period_starts_on)
             as starts_on,
           coalesce((b.ends_at at time zone 'America/New_York')::date, s.period_next_starts_on)
             as next_starts_on
      from public.report_sends s
      left join lateral private.current_period(s.company_id, s.sent_at) b on true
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

drop function private.billing_period(date, timestamptz);

-- ------------------------------------------------------------ Admin statuses

/* The admin lists work out a status per company; only an admin is told about payment. */
create function private.access_for_admin(p_company_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when private.is_admin()
    then private.subscription_access(p_company_id, now()) else 'none' end;
$$;

create or replace function public.account_status(company public.companies) returns text
language sql stable security invoker set search_path = '' as $$
  select case
    when company.blocked_at is not null then 'blocked'
    when company.onboarded_at is null then 'setup_incomplete'
    when not exists (
      select 1 from public.company_counties x join public.counties c on c.id = x.county_id
       where x.company_id = company.id and c.is_live) then 'waitlist'
    else case private.access_for_admin(company.id)
      when 'active' then 'active'
      when 'grace' then 'payment_overdue'
      when 'paused' then 'paused'
      else 'no_subscription'
    end
  end;
$$;

-- ------------------------------------------------------------------- Grants

revoke execute on function
  private.current_period(uuid, timestamptz), private.set_billing_secret(text),
  private.record_billing(text, text), private.report_companies(uuid), private.my_overview(),
  private.access_for_admin(uuid), public.set_billing_secret(text),
  public.record_billing(text, text), public.report_companies(uuid), public.my_overview()
from public, anon, authenticated;

grant execute on function
  private.report_companies(uuid), public.report_companies(uuid), private.my_overview(),
  public.my_overview(), private.access_for_admin(uuid)
to authenticated;
-- Stripe's notifications arrive signed out. The proof is what protects these.
grant execute on function
  private.record_billing(text, text), public.record_billing(text, text)
to anon, authenticated;
grant execute on function
  private.set_billing_secret(text), public.set_billing_secret(text)
to service_role;
