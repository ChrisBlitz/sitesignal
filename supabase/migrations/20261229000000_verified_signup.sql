-- Nothing supplied before an email address is proven may survive the proof, and
-- a session that has ended loses its access at once.

-- Anyone can sign up with any address. Whatever password they chose is erased
-- at the moment the owner of the inbox confirms it, however they confirm it
-- (confirmation, recovery or emailed sign-in link). The owner then chooses one.
--
-- This also applies to accounts made with the admin API, which confirms them
-- after inserting them: a password passed to createUser does not work.
create function private.discard_unproven_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    new.encrypted_password := '';
  end if;

  -- There is no change-of-email feature. Without one, an account could be moved
  -- onto a stranger's address and wait for them to click the link.
  if new.email is distinct from old.email
     or (coalesce(new.email_change, '') <> '' and new.email_change is distinct from old.email_change)
  then
    raise exception 'Email addresses cannot be changed' using errcode = 'check_violation';
  end if;
  return new;
end $$;

revoke execute on function private.discard_unproven_signup() from public;

create trigger before_auth_user_update
  before update on auth.users
  for each row execute function private.discard_unproven_signup();

-- Confirmation now creates the profile only. Names and the company come from the
-- confirmed owner, never from data typed at sign-up.
create or replace function public.handle_auth_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is null then
    return new;
  end if;
  insert into public.users (id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end $$;

-- An access token stays cryptographically valid until it expires, even after
-- its session is signed out. So every row policy also asks whether the session
-- behind the token still exists.
create function private.session_is_live() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.sessions s
    where s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid
      and s.user_id = auth.uid()
  );
$$;

revoke execute on function private.session_is_live() from public;
grant execute on function private.session_is_live() to authenticated;

-- Restrictive: applies on top of every other policy. New tables need this too;
-- supabase/tests fails if one is missing.
do $$
declare
  target text;
begin
  for target in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  loop
    execute format(
      'create policy "live session only" on public.%I as restrictive for all to authenticated '
      'using ((select private.session_is_live())) with check ((select private.session_is_live()))',
      target
    );
  end loop;
end $$;

-- A confirmed user finishes registration by naming themselves and their company.
create function private.set_up_company(p_full_name text, p_company_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  person text := btrim(coalesce(p_full_name, ''));
  company text := btrim(coalesce(p_company_name, ''));
  new_company_id uuid;
begin
  if caller is null or not private.session_is_live() then
    raise exception 'Not signed in' using errcode = 'insufficient_privilege';
  end if;
  if length(person) not between 1 and 200 or length(company) not between 1 and 200 then
    raise exception 'A name and a company name are required' using errcode = 'check_violation';
  end if;

  -- One at a time per user, so a double submit cannot make two companies.
  perform pg_advisory_xact_lock(hashtextextended(caller::text, 0));
  if exists (select 1 from public.company_memberships m where m.user_id = caller)
     or exists (select 1 from public.platform_admins a where a.user_id = caller)
  then
    raise exception 'This account is already set up' using errcode = 'unique_violation';
  end if;

  update public.users set name = person where id = caller;
  insert into public.companies (name) values (company) returning id into new_company_id;
  insert into public.company_memberships (company_id, user_id) values (new_company_id, caller);
  return new_company_id;
end $$;

revoke execute on function private.set_up_company(text, text) from public;
grant execute on function private.set_up_company(text, text) to authenticated;

create function public.create_my_company(p_full_name text, p_company_name text) returns uuid
language sql security invoker set search_path = '' as $$
  select private.set_up_company(p_full_name, p_company_name);
$$;

revoke execute on function public.create_my_company(text, text) from public, anon;
grant execute on function public.create_my_company(text, text) to authenticated;
