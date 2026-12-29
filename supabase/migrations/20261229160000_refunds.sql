-- M18: guarantee refunds.
--
-- A paid period that ends with fewer than six counting leads is owed one refund
-- of its full plan price. Which periods those are is worked out when asked, so a
-- late correction puts one on the list by itself. An admin approves each refund.
-- What Stripe did with it arrives by the same proven path as other billing
-- records; no signed-in user can write it.
--
-- Nothing here changes or deletes existing rows.

-- ------------------------------------------------------------------- Records

-- Set while a card dispute on the period's payment is open or lost.
alter table public.billing_periods add column disputed boolean not null default false;

create table public.guarantee_refunds (
  id uuid primary key default gen_random_uuid(),
  billing_period_id uuid not null unique references public.billing_periods (id) on delete restrict,
  company_id uuid not null,
  leads_delivered int not null check (leads_delivered >= 0),
  amount_cents int not null check (amount_cents in (9900, 15000)),
  -- approved: to be sent. settled: closed by hand, outside the app.
  status text not null check (status in ('approved', 'pending', 'succeeded', 'failed', 'settled')),
  -- Counts the tries, so each has its own idempotency key.
  attempt int not null default 1 check (attempt >= 1),
  stripe_refund_id text check (length(stripe_refund_id) <= 200),
  failure_reason text check (length(failure_reason) <= 500),
  note text check (length(note) <= 500),
  reference text check (length(reference) <= 200),
  approved_by uuid,
  approved_by_email text not null default '',
  approved_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  as_of timestamptz,
  email_attempted_at timestamptz,
  notified_at timestamptz,
  constraint guarantee_refunds_settled check (
    status <> 'settled' or (note is not null and reference is not null))
);
create index guarantee_refunds_company_idx on public.guarantee_refunds (company_id);

create table public.guarantee_refund_events (
  id bigint generated always as identity primary key,
  refund_id uuid not null references public.guarantee_refunds (id) on delete cascade,
  status text not null,
  attempt int not null,
  detail text not null default '',
  -- Null when Stripe said so.
  actor_id uuid,
  at timestamptz not null default clock_timestamp()
);
create index guarantee_refund_events_refund_idx on public.guarantee_refund_events (refund_id, id);

grant select on public.guarantee_refunds, public.guarantee_refund_events to authenticated;
grant select, insert, update, delete
  on public.guarantee_refunds, public.guarantee_refund_events to service_role;

alter table public.guarantee_refunds enable row level security;
alter table public.guarantee_refund_events enable row level security;
revoke all on public.guarantee_refunds, public.guarantee_refund_events from anon;

-- Customers read theirs through my_refunds(), which leaves out who and why.
create policy "admins read" on public.guarantee_refunds
  for select to authenticated using (private.is_admin());
create policy "admins read" on public.guarantee_refund_events
  for select to authenticated using (private.is_admin());
do $$
declare
  target text;
begin
  foreach target in array array['guarantee_refunds', 'guarantee_refund_events'] loop
    execute format(
      'create policy "live session only" on public.%I as restrictive for all to authenticated
         using ((select private.session_is_live())) with check ((select private.session_is_live()))',
      target);
  end loop;
end $$;

create function private.record_refund_event() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status <> old.status or new.attempt <> old.attempt then
    insert into public.guarantee_refund_events (refund_id, status, attempt, detail, actor_id)
    values (new.id, new.status, new.attempt,
            coalesce(case when new.status = 'failed' then new.failure_reason
                          when new.status = 'settled' then new.note end, ''),
            auth.uid());
  end if;
  return null;
end $$;
create trigger guarantee_refunds_history after insert or update on public.guarantee_refunds
  for each row execute function private.record_refund_event();

-- --------------------------------------------------------------- What is owed

/*
 * The leads that count toward a period's guarantee. A lead marked incorrect more
 * than 90 days after the period ended no longer changes it (New York days).
 */
create function private.counting_leads(p_company_id uuid, p_from timestamptz, p_to timestamptz)
returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int
    from public.lead_assignments a
    join public.leads l on l.id = a.lead_id
   where a.company_id = p_company_id
     and a.delivered_at >= p_from and a.delivered_at < p_to
     and (l.invalidated_at is null
          or (l.invalidated_at at time zone 'America/New_York')::date
             > (p_to at time zone 'America/New_York')::date + 90)
     and not exists (
       select 1 from public.lead_disputes d
        where d.assignment_id = a.id and d.outcome = 'confirmed');
$$;

/* Why a refund can't be sent by the app. Null when it can. */
create function private.refund_hold(p public.billing_periods) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not exists (select 1 from public.companies c where c.id = p.company_id) then 'company_gone'
    when p.disputed then 'disputed'
    when p.refunded_cents > 0 then 'partly_refunded'
    when p.charged_cents < p.plan_cents then 'undercharged'
  end;
$$;

/* Paid, ended periods short of six with no refund record. */
create function private.refunds_due()
returns table (
  period_id uuid, company_id uuid, company_name text, starts_at timestamptz,
  ends_at timestamptz, delivered int, amount_cents int, hold text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query
    select p.id, p.company_id, coalesce(c.name, 'Deleted company'), p.starts_at, p.ends_at,
           n.delivered, p.plan_cents, private.refund_hold(p)
      from public.billing_periods p
      cross join lateral (
        select private.counting_leads(p.company_id, p.starts_at, p.ends_at) as delivered) n
      left join public.companies c on c.id = p.company_id
     where p.status = 'paid' and p.ends_at <= clock_timestamp() and n.delivered < 6
       -- Returned in full by hand already.
       and p.refunded_cents < p.plan_cents
       and not exists (select 1 from public.guarantee_refunds r where r.billing_period_id = p.id)
     order by p.ends_at;
end $$;

/*
 * Counts again with the period locked, then records the approval. saved (with
 * the refund's id), not_due or held.
 */
create function private.approve_refund(p_period_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  period public.billing_periods;
  delivered int;
  new_id uuid;
begin
  perform private.require_admin();
  select * into period from public.billing_periods p where p.id = p_period_id for no key update;
  if not found or period.status <> 'paid' or period.ends_at > clock_timestamp()
     or period.refunded_cents >= period.plan_cents
     or exists (select 1 from public.guarantee_refunds r where r.billing_period_id = period.id)
  then
    return jsonb_build_object('result', 'not_due');
  end if;
  delivered := private.counting_leads(period.company_id, period.starts_at, period.ends_at);
  if delivered >= 6 then
    return jsonb_build_object('result', 'not_due');
  end if;
  if private.refund_hold(period) is not null then
    return jsonb_build_object('result', 'held');
  end if;
  insert into public.guarantee_refunds (
    billing_period_id, company_id, leads_delivered, amount_cents, status,
    approved_by, approved_by_email)
  values (
    period.id, period.company_id, delivered, period.plan_cents, 'approved', auth.uid(),
    coalesce((select u.email from public.users u where u.id = auth.uid()), ''))
  returning id into new_id;
  return jsonb_build_object('result', 'saved', 'id', new_id);
end $$;

/* A failed refund, to be sent again. saved, stale or held. */
create function private.retry_refund(p_refund_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  refund public.guarantee_refunds;
  period public.billing_periods;
begin
  perform private.require_admin();
  select * into refund from public.guarantee_refunds r where r.id = p_refund_id for update;
  if not found or refund.status <> 'failed' then
    return 'stale';
  end if;
  select * into period from public.billing_periods p where p.id = refund.billing_period_id;
  if private.refund_hold(period) is not null then
    return 'held';
  end if;
  update public.guarantee_refunds
     set status = 'approved', attempt = attempt + 1, stripe_refund_id = null,
         failure_reason = null, approved_by = auth.uid(),
         approved_by_email = coalesce((select u.email from public.users u where u.id = auth.uid()), ''),
         approved_at = clock_timestamp(), updated_at = clock_timestamp()
   where id = refund.id;
  return 'saved';
end $$;

/*
 * Closes by hand what the app can't send: a held period, or a failed refund.
 * A refund that is simply due can't be closed this way. saved or stale.
 */
create function private.settle_refund(p_period_id uuid, p_note text, p_reference text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  period public.billing_periods;
  refund public.guarantee_refunds;
  delivered int;
  why text := btrim(coalesce(p_note, ''));
  ref text := btrim(coalesce(p_reference, ''));
  me text;
begin
  perform private.require_admin();
  if private.is_blank(why) or length(why) > 500 or private.is_blank(ref) or length(ref) > 200 then
    raise exception 'Give a note and a reference' using errcode = 'check_violation';
  end if;
  select * into period from public.billing_periods p where p.id = p_period_id for no key update;
  if not found then
    return 'stale';
  end if;
  me := coalesce((select u.email from public.users u where u.id = auth.uid()), '');
  select * into refund from public.guarantee_refunds r
   where r.billing_period_id = period.id for update;
  if found then
    if not (refund.status = 'failed'
            or (refund.status = 'approved' and private.refund_hold(period) is not null)) then
      return 'stale';
    end if;
    update public.guarantee_refunds
       set status = 'settled', note = why, reference = ref, approved_by = auth.uid(),
           approved_by_email = me, updated_at = clock_timestamp()
     where id = refund.id;
    return 'saved';
  end if;
  delivered := private.counting_leads(period.company_id, period.starts_at, period.ends_at);
  if period.status <> 'paid' or period.ends_at > clock_timestamp() or delivered >= 6
     or period.refunded_cents >= period.plan_cents or private.refund_hold(period) is null then
    return 'stale';
  end if;
  insert into public.guarantee_refunds (
    billing_period_id, company_id, leads_delivered, amount_cents, status, note, reference,
    approved_by, approved_by_email)
  values (period.id, period.company_id, delivered, period.plan_cents, 'settled', why, ref,
          auth.uid(), me);
  return 'saved';
end $$;

-- -------------------------------------------------------------------- Reading

/*
 * Every refund record, and periods returned in full by hand in Stripe, newest
 * first. Admins only.
 */
create function private.refund_log()
returns table (
  id uuid, period_id uuid, company_id uuid, company_name text, starts_at timestamptz,
  ends_at timestamptz, delivered int, amount_cents int, status text, attempt int,
  failure_reason text, note text, reference text, approved_by_email text,
  updated_at timestamptz, hold text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query
    select r.id, p.id, p.company_id, coalesce(c.name, 'Deleted company'), p.starts_at, p.ends_at,
           r.leads_delivered, coalesce(r.amount_cents, p.refunded_cents),
           coalesce(r.status, 'by_hand'), r.attempt, r.failure_reason, r.note, r.reference,
           r.approved_by_email, coalesce(r.updated_at, p.as_of), private.refund_hold(p)
      from public.billing_periods p
      left join public.guarantee_refunds r on r.billing_period_id = p.id
      left join public.companies c on c.id = p.company_id
     where r.id is not null or p.refunded_cents >= p.plan_cents
     -- Unfinished ones first, so the limit never hides one.
     order by coalesce(r.status in ('approved', 'pending', 'failed'), false) desc,
              coalesce(r.updated_at, p.as_of) desc
     limit 100;
end $$;

/* The signed-in company's refunds, without who approved them or any note. */
create function private.my_refunds()
returns table (
  period_id uuid, starts_at timestamptz, ends_at timestamptz, delivered int,
  amount_cents int, status text, updated_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select p.id, p.starts_at, p.ends_at, r.leads_delivered,
         coalesce(r.amount_cents, p.refunded_cents), coalesce(r.status, 'by_hand'),
         coalesce(r.updated_at, p.as_of)
    from public.billing_periods p
    left join public.guarantee_refunds r on r.billing_period_id = p.id
   where p.company_id in (select private.my_company_ids())
     and (select private.session_is_live())
     and (r.id is not null or p.refunded_cents >= p.plan_cents)
   order by p.starts_at desc;
$$;

/* Each company with billing: where it stands now. Admins only. */
create function private.billing_overview()
returns table (
  company_id uuid, company_name text, access text, plan_cents int, starts_at timestamptz,
  ends_at timestamptz, delivered int, cancel_at timestamptz, blocked boolean
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query
    select c.id, c.name, private.subscription_access(c.id, clock_timestamp()), p.plan_cents,
           cur.starts_at, cur.ends_at, coalesce(g.delivered_leads, 0), s.cancel_at,
           c.blocked_at is not null
      from public.companies c
      join public.company_subscriptions s on s.company_id = c.id
      left join lateral private.current_period(c.id, clock_timestamp()) cur on true
      left join lateral (
        select b.plan_cents from public.billing_periods b
         where b.company_id = c.id and b.starts_at = cur.starts_at and b.status <> 'void'
         limit 1) p on true
      left join lateral private.period_progress(c.id, clock_timestamp()) g on true
     order by lower(c.name), c.id;
end $$;

create function public.refunds_due()
returns table (
  period_id uuid, company_id uuid, company_name text, starts_at timestamptz,
  ends_at timestamptz, delivered int, amount_cents int, hold text
) language sql stable security invoker set search_path = '' as $$
  select * from private.refunds_due();
$$;
create function public.approve_refund(p_period_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.approve_refund(p_period_id);
$$;
create function public.retry_refund(p_refund_id uuid)
returns text language sql security invoker set search_path = '' as $$
  select private.retry_refund(p_refund_id);
$$;
create function public.settle_refund(p_period_id uuid, p_note text, p_reference text)
returns text language sql security invoker set search_path = '' as $$
  select private.settle_refund(p_period_id, p_note, p_reference);
$$;
create function public.refund_log()
returns table (
  id uuid, period_id uuid, company_id uuid, company_name text, starts_at timestamptz,
  ends_at timestamptz, delivered int, amount_cents int, status text, attempt int,
  failure_reason text, note text, reference text, approved_by_email text,
  updated_at timestamptz, hold text
) language sql stable security invoker set search_path = '' as $$
  select * from private.refund_log();
$$;
create function public.my_refunds()
returns table (
  period_id uuid, starts_at timestamptz, ends_at timestamptz, delivered int,
  amount_cents int, status text, updated_at timestamptz
) language sql stable security invoker set search_path = '' as $$
  select * from private.my_refunds();
$$;
create function public.billing_overview()
returns table (
  company_id uuid, company_name text, access text, plan_cents int, starts_at timestamptz,
  ends_at timestamptz, delivered int, cancel_at timestamptz, blocked boolean
) language sql stable security invoker set search_path = '' as $$
  select * from private.billing_overview();
$$;

-- ------------------------------------------------- What Stripe says, extended
-- record_billing as in M17, with three changes: a period's refunded amount is
-- what Stripe says now (a refund that fails no longer stays counted), disputes
-- are kept on the period, and our own refunds are recorded.

create or replace function private.record_billing(p_payload text, p_proof text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  signing text;
  body jsonb;
  company public.companies;
  customer text;
  asked timestamptz;
  subscription jsonb;
  item jsonb;
  owed jsonb;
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
      charged_cents, refunded_cents, status, paid_at, payment_intent_id, as_of, disputed)
    values (
      company.id, item ->> 'invoiceId', item ->> 'subscriptionId',
      (item ->> 'startsAt')::timestamptz, (item ->> 'endsAt')::timestamptz,
      (item ->> 'planCents')::int, (item ->> 'chargedCents')::int,
      (item ->> 'refundedCents')::int, item ->> 'status', (item ->> 'paidAt')::timestamptz,
      item ->> 'paymentIntentId', asked,
      coalesce((item ->> 'disputed')::boolean, false))
    on conflict (stripe_invoice_id) do update set
      starts_at = excluded.starts_at, ends_at = excluded.ends_at,
      plan_cents = excluded.plan_cents, charged_cents = excluded.charged_cents,
      refunded_cents = excluded.refunded_cents, disputed = excluded.disputed,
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

  -- Our refunds, as Stripe has them. News of an earlier try is ignored.
  for item in select * from jsonb_array_elements(coalesce(body -> 'refunds', '[]')) loop
    update public.guarantee_refunds r set
      status = item ->> 'status', stripe_refund_id = item ->> 'stripeRefundId',
      failure_reason = left(item ->> 'reason', 500), as_of = asked,
      updated_at = case when r.status = item ->> 'status' then r.updated_at
                        else clock_timestamp() end
     where r.id = (item ->> 'refundRowId')::uuid and r.company_id = company.id
       and r.attempt = (item ->> 'attempt')::int
       and (r.as_of is null or r.as_of <= asked)
       and r.status <> 'settled'
       and item ->> 'status' in ('pending', 'succeeded', 'failed')
       -- A failed try stays failed.
       and (r.status <> 'failed' or item ->> 'status' = 'failed');
  end loop;

  -- Stripe would not make the refund at all.
  for item in select * from jsonb_array_elements(coalesce(body -> 'refusals', '[]')) loop
    update public.guarantee_refunds r set
      status = 'failed', failure_reason = left(item ->> 'reason', 500), as_of = asked,
      updated_at = clock_timestamp()
     where r.id = (item ->> 'refundRowId')::uuid and r.company_id = company.id
       and r.attempt = (item ->> 'attempt')::int and r.status = 'approved';
  end loop;

  update public.guarantee_refunds r set notified_at = clock_timestamp()
   where r.company_id = company.id and r.notified_at is null
     and r.id in (select value::uuid from jsonb_array_elements_text(coalesce(body -> 'notified', '[]')));

  -- Refunds the customer has not been told about. Tries stop after 23 hours, as
  -- the email service forgets a send after 24.
  with due as (
    update public.guarantee_refunds r
       set email_attempted_at = coalesce(r.email_attempted_at, clock_timestamp())
     where r.company_id = company.id and r.status = 'succeeded' and r.notified_at is null
       and (r.email_attempted_at is null
            or r.email_attempted_at > clock_timestamp() - interval '23 hours')
    returning r.id, r.attempt, r.amount_cents, r.billing_period_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'refundRowId', d.id, 'attempt', d.attempt, 'amountCents', d.amount_cents,
           'startsAt', p.starts_at, 'endsAt', p.ends_at,
           'email', (select u.email from public.company_memberships m
                       join public.users u on u.id = m.user_id
                      where m.company_id = company.id limit 1))), '[]')
    into owed
    from due d join public.billing_periods p on p.id = d.billing_period_id;

  return jsonb_build_object(
    'result', 'saved', 'blocked', company.blocked_at is not null, 'notify', owed);
end $$;

revoke all on function
  private.record_refund_event(), private.counting_leads(uuid, timestamptz, timestamptz),
  private.refund_hold(public.billing_periods)
  from public, anon, authenticated;

revoke all on function
  private.refunds_due(), private.approve_refund(uuid), private.retry_refund(uuid),
  private.settle_refund(uuid, text, text), private.refund_log(), private.my_refunds(),
  private.billing_overview(), public.refunds_due(), public.approve_refund(uuid),
  public.retry_refund(uuid), public.settle_refund(uuid, text, text), public.refund_log(),
  public.my_refunds(), public.billing_overview()
  from public, anon;
grant execute on function
  private.refunds_due(), private.approve_refund(uuid), private.retry_refund(uuid),
  private.settle_refund(uuid, text, text), private.refund_log(), private.my_refunds(),
  private.billing_overview(), public.refunds_due(), public.approve_refund(uuid),
  public.retry_refund(uuid), public.settle_refund(uuid, text, text), public.refund_log(),
  public.my_refunds(), public.billing_overview()
  to authenticated;
