-- M6: public building permits. Internal research data: admins only.
-- Customers never read this table; permit facts reach them through delivered leads.

create table public.permits (
  id uuid primary key default gen_random_uuid(),
  permit_number text not null check (length(btrim(permit_number)) between 1 and 60),
  issuing_authority text not null check (length(btrim(issuing_authority)) between 1 and 120),
  address text not null check (length(btrim(address)) between 1 and 200),
  city text not null check (length(btrim(city)) between 1 and 80),
  county_id uuid not null references public.counties (id) on delete restrict,
  project_type text not null check (
    project_type in ('tenant_improvement', 'new_construction', 'interior_alteration', 'change_of_use')
  ),
  issue_date date not null,
  applicant text not null default '' check (length(applicant) <= 200),
  description text not null check (length(btrim(description)) between 1 and 4000),
  -- Web links only, so a stored value is always safe to open.
  source_url text not null check (source_url ~* '^https?://[^[:space:]]+$' and length(source_url) <= 2000),
  research_status text not null default 'new' check (
    research_status in ('new', 'in_research', 'qualified', 'early_watch', 'not_relevant')
  ),
  search_text text generated always as (lower(permit_number || ' ' || address || ', ' || city)) stored,
  created_by uuid default auth.uid() references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One permit per authority and number, however it is capitalised or padded.
create unique index permits_authority_number_key
  on public.permits (lower(btrim(issuing_authority)), lower(btrim(permit_number)));
create index permits_issue_date_idx on public.permits (issue_date desc, permit_number desc);
create index permits_county_idx on public.permits (county_id);
create index permits_research_status_idx on public.permits (research_status);

create trigger permits_updated_at before update on public.permits
  for each row execute function public.set_updated_at();

alter table public.permits enable row level security;

grant select on public.permits to authenticated;
-- Status, author and dates are not writable from a session.
grant insert (
  permit_number, issuing_authority, address, city, county_id, project_type,
  issue_date, applicant, description, source_url
) on public.permits to authenticated;

create policy "admins read permits" on public.permits
  for select to authenticated using ((select private.is_admin()));
create policy "admins add permits" on public.permits
  for insert to authenticated with check ((select private.is_admin()));
