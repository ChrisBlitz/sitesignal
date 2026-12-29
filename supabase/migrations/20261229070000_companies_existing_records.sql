-- M10 follow-up: keep companies that existed before M10 as they were, and usable.

-- ------------------------------------------------------------ Old free text

/*
 * As table constraints, these checks ran on every update of a row, so a company
 * holding an older value could not even be blocked. They now check a value only
 * when it is written. Nothing stored is changed.
 */
alter table public.companies
  drop constraint companies_name_visible,
  drop constraint companies_website_visible,
  drop constraint companies_phone_visible,
  drop constraint companies_employee_range_known;

create function private.check_company_text() returns trigger
language plpgsql set search_path = '' as $$
declare
  fresh boolean := tg_op = 'INSERT';
begin
  if ((fresh or new.name is distinct from old.name) and private.is_blank(new.name))
     or ((fresh or new.website is distinct from old.website)
         and new.website is not null and private.is_blank(new.website))
     or ((fresh or new.phone is distinct from old.phone)
         and new.phone is not null and private.is_blank(new.phone))
     or ((fresh or new.employee_range is distinct from old.employee_range)
         and new.employee_range is not null
         and new.employee_range not in ('1-5', '6-15', '16-30', '31+'))
  then
    raise exception 'company_text' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger companies_check_text before insert or update on public.companies
  for each row execute function private.check_company_text();

revoke execute on function private.check_company_text() from public;

-- --------------------------------------------------------- Existing choices

-- A county that was never covered is waitlist interest, not a service area.
insert into public.company_waitlist (company_id, county_id)
select x.company_id, x.county_id
  from public.company_counties x
  join public.counties c on c.id = x.county_id
  join public.companies k on k.id = x.company_id
 where not c.is_live and k.onboarded_at is null
on conflict do nothing;

delete from public.company_counties x
 using public.counties c, public.companies k
 where c.id = x.county_id and k.id = x.company_id and not c.is_live and k.onboarded_at is null;

-- Companies that had already chosen an area and a specialty don't onboard again.
update public.companies k set onboarded_at = now()
 where k.onboarded_at is null
   and exists (select 1 from public.company_specialties x where x.company_id = k.id)
   and (exists (select 1 from public.company_counties x where x.company_id = k.id)
     or exists (select 1 from public.company_waitlist x where x.company_id = k.id));
