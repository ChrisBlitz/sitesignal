-- M14: what each company is due, what its next report would hold, and the
-- introduction an admin writes for it. Nothing is sent and nothing is delivered.
--
-- The rules for who may receive a lead are split in two, unchanged, so a report
-- holds a lead back by the same checks that refuse an assignment.
--
-- Nothing here changes or deletes existing rows.

-- ------------------------------------------------------------- The same rules

/* What stops this lead going to anyone. */
create function private.lead_problem(p_lead_id uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  lead public.leads;
begin
  select * into lead from public.leads l where l.id = p_lead_id;
  if lead.qualified_at is null or lead.invalidated_at is not null then
    return 'lead_not_qualified';
  end if;
  if not exists (
    select 1 from public.permits p join public.counties c on c.id = p.county_id
     where p.id = lead.main_permit_id and c.is_live
  ) then
    return 'county_not_live';
  end if;
  if private.is_duplicate_lead(p_lead_id) then
    return 'duplicate_lead';
  end if;
  return null;
end $$;

/* What stops this company receiving it. */
create function private.company_problem(p_lead_id uuid, p_company_id uuid, p_now timestamptz)
returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  company public.companies;
  access text;
  progress record;
begin
  select * into company from public.companies c where c.id = p_company_id;
  if company.blocked_at is not null then
    return 'company_blocked';
  end if;
  if company.onboarded_at is null then
    return 'setup_incomplete';
  end if;
  if not private.company_covers(p_company_id, p_lead_id) then
    return 'outside_service_area';
  end if;
  access := private.subscription_access(p_company_id, p_now);
  if access = 'none' then
    return 'no_subscription';
  end if;
  if access = 'paused' then
    return 'subscription_paused';
  end if;
  if not private.company_does(p_company_id, p_lead_id) then
    return 'wrong_specialty';
  end if;
  -- Two reports a period, plus the top-up report while short of six.
  select * into progress from private.period_progress(p_company_id, p_now);
  if progress.reports_sent >= 3
     or (progress.reports_sent = 2 and progress.delivered_leads >= 6) then
    return 'reports_sent';
  end if;
  return null;
end $$;

/* As before, built from the two above. */
create or replace function private.assignment_problem(
  p_lead_id uuid, p_company_id uuid, p_now timestamptz
) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  problem text := private.lead_problem(p_lead_id);
begin
  if problem is not null then
    return problem;
  end if;
  if exists (
    select 1 from public.lead_assignments a
     where a.lead_id = p_lead_id and a.company_id = p_company_id
  ) then
    return 'already_assigned';
  end if;
  if (select count(*) from public.lead_assignments a where a.lead_id = p_lead_id) >= 3 then
    return 'lead_full';
  end if;
  return private.company_problem(p_lead_id, p_company_id, p_now);
end $$;

-- ------------------------------------------------------------------- Reports

/* The next report of a company: for now, only its introduction. */
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null unique references public.companies (id) on delete cascade,
  intro text check (intro is null or (length(intro) <= 1000 and not private.is_blank(intro))),
  -- Goes up with each save, so an old page can't overwrite a newer one.
  version int not null default 1,
  updated_by uuid,
  updated_by_email text not null default '',
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.reports enable row level security;
revoke all on public.reports from anon, authenticated;
grant select on public.reports to authenticated;
revoke insert, update, delete, truncate on public.reports from service_role;
grant select on public.reports to service_role;

create policy "admins read" on public.reports
  for select to authenticated using ((select private.is_admin()));
create policy "live session only" on public.reports as restrictive for all to authenticated
  using ((select private.session_is_live())) with check ((select private.session_is_live()));

create function private.require_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() or not private.session_is_live() then
    raise exception 'Only admins can prepare reports' using errcode = 'insufficient_privilege';
  end if;
end $$;

/* Every company with a subscription, or the one named, and where its period stands. */
create function private.report_companies(p_company_id uuid)
returns table (
  company_id uuid, name text, recipient_name text, recipient_email text, anchor_date date,
  access text, blocked boolean, onboarded boolean, reports_sent int, delivered_leads int,
  ready_leads int, held_leads int
)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query
  select c.id, c.name, coalesce(u.name, ''), coalesce(u.email, ''), s.anchor_date,
         private.subscription_access(c.id, now()),
         c.blocked_at is not null, c.onboarded_at is not null,
         coalesce(g.reports_sent, 0), coalesce(g.delivered_leads, 0),
         w.ready, w.held
    from public.companies c
    left join public.company_subscriptions s on s.company_id = c.id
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
           where a.company_id = c.id and a.delivered_at is null
        ) h
    ) w
   where case when p_company_id is null then s.company_id is not null else c.id = p_company_id end
   order by lower(c.name), c.id;
end $$;

/*
 * Every lead assigned to the company and not yet sent, as it would be sent now,
 * with why it is held back or null.
 */
create function private.report_items(p_company_id uuid)
returns table (assignment_id uuid, lead_id uuid, lead jsonb, problem text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query
  select a.id, a.lead_id, private.lead_as_sent(a.lead_id),
         coalesce(private.lead_problem(a.lead_id),
                  private.company_problem(a.lead_id, a.company_id, now()))
    from public.lead_assignments a
   where a.company_id = p_company_id and a.delivered_at is null
   order by a.assigned_at, a.id;
end $$;

/*
 * p_version is the one the admin saw, or 0 when there was none. Returns saved,
 * stale or not_found. An empty introduction removes it.
 */
create function private.save_report_intro(p_company_id uuid, p_version int, p_intro text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  written text := btrim(coalesce(p_intro, ''), e' \t\r\n');
  seen int;
  editor text;
begin
  perform private.require_admin();
  if length(written) > 1000 then
    raise exception 'Use 1,000 characters or fewer' using errcode = 'check_violation';
  end if;
  if private.is_blank(written) then
    written := null;
  end if;
  -- The lock on the company makes two first saves take turns.
  perform 1 from public.companies c where c.id = p_company_id for no key update;
  if not found then
    return 'not_found';
  end if;
  select r.version into seen from public.reports r where r.company_id = p_company_id;
  if coalesce(seen, 0) is distinct from p_version then
    return 'stale';
  end if;
  select coalesce(u.email, '') into editor from public.users u where u.id = auth.uid();
  insert into public.reports (company_id, intro, updated_by, updated_by_email)
  values (p_company_id, written, auth.uid(), coalesce(editor, ''))
  on conflict (company_id) do update set
    intro = excluded.intro, version = public.reports.version + 1,
    updated_by = excluded.updated_by, updated_by_email = excluded.updated_by_email,
    updated_at = clock_timestamp();
  return 'saved';
end $$;

-- ------------------------------------------------------------------ Wrappers

create function public.report_companies(p_company_id uuid default null)
returns table (
  company_id uuid, name text, recipient_name text, recipient_email text, anchor_date date,
  access text, blocked boolean, onboarded boolean, reports_sent int, delivered_leads int,
  ready_leads int, held_leads int
)
language sql stable security invoker set search_path = '' as $$
  select * from private.report_companies(p_company_id);
$$;
create function public.report_items(p_company_id uuid)
returns table (assignment_id uuid, lead_id uuid, lead jsonb, problem text)
language sql stable security invoker set search_path = '' as $$
  select * from private.report_items(p_company_id);
$$;
create function public.save_report_intro(p_company_id uuid, p_version int, p_intro text)
returns text language sql security invoker set search_path = '' as $$
  select private.save_report_intro(p_company_id, p_version, p_intro);
$$;

revoke execute on function
  private.lead_problem(uuid), private.company_problem(uuid, uuid, timestamptz),
  private.require_admin(), private.report_companies(uuid), private.report_items(uuid),
  private.save_report_intro(uuid, int, text), public.report_companies(uuid),
  public.report_items(uuid), public.save_report_intro(uuid, int, text)
from public, anon;

grant execute on function
  private.report_companies(uuid), private.report_items(uuid),
  private.save_report_intro(uuid, int, text), public.report_companies(uuid),
  public.report_items(uuid), public.save_report_intro(uuid, int, text)
to authenticated;
