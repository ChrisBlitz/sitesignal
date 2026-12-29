-- M15, as approved: nothing is recorded as sent without evidence that the
-- provider accepted it.
--
-- * The app proves an acceptance or a refusal came from its own call to the
--   provider, with a secret no signed-in user holds.
-- * An admin can mark an unconfirmed send as sent only when the provider's signed
--   notification names that send.
--
-- Nothing here changes or deletes existing rows.

-- --------------------------------------------------------- What the app holds

create table private.sending_secret (
  one boolean primary key default true check (one),
  secret text not null
);
alter table private.sending_secret enable row level security;
revoke all on private.sending_secret from public, anon, authenticated, service_role;

/* The same value as REPORT_SENDING_SECRET, stored once with scripts/set-email-secrets.mjs. */
create function private.set_sending_secret(p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_secret is null or length(p_secret) < 32 then
    raise exception 'Use at least 32 characters' using errcode = 'check_violation';
  end if;
  insert into private.sending_secret (secret) values (p_secret)
  on conflict (one) do update set secret = excluded.secret;
end $$;

/* Whether the caller holds the secret, shown by signing this message with it. */
create function private.proves(p_message text, p_proof text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p_proof = encode(extensions.hmac(
             convert_to(p_message, 'UTF8'), convert_to(s.secret, 'UTF8'), 'sha256'), 'hex')
      from private.sending_secret s), false);
$$;

/* Asked before anything is written down, so a send never starts that can't be recorded. */
create function private.sending_ready(p_proof text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return private.proves('ready', p_proof);
end $$;

-- --------------------------------------------------- What the provider says

alter table public.email_events add column send_id uuid;
create index email_events_send_idx on public.email_events (send_id);
alter table public.email_events drop constraint email_events_kind_check;
alter table public.email_events add constraint email_events_kind_check check (kind in (
  'sent', 'delivered', 'delayed', 'bounced', 'complained', 'failed', 'suppressed'));

alter table public.report_sends
  add column resolution_evidence text
    check (resolution_evidence is null or length(resolution_evidence) <= 500),
  add column resolution_event_id text;

/* Whether the provider's signed news shows it accepted this send, and under which id. */
create function private.acceptance_of(p_send_id uuid)
returns table (event_id text, message_id text)
language sql stable security definer set search_path = '' as $$
  select e.event_id, e.message_id from public.email_events e
   where e.send_id = p_send_id
     and e.kind in ('sent', 'delivered', 'delayed', 'bounced', 'complained', 'suppressed')
   order by e.received_at, e.event_id
   limit 1;
$$;

/* As before, also keeping which send an email belongs to, and that it was accepted. */
create or replace function private.receive_email_event(
  p_event_id text, p_timestamp text, p_signature text, p_payload text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  signing text;
  expected text;
  body jsonb;
  tags jsonb;
  tagged text;
  kind text;
  message text;
  happened timestamptz;
begin
  select w.secret into signing from private.email_webhook w;
  if signing is null then
    return 'not_set_up';
  end if;
  if p_event_id is null or p_signature is null or p_payload is null
     or length(p_event_id) not between 1 and 200 or length(p_payload) > 100000
     or p_timestamp is null or p_timestamp !~ '^[0-9]{1,12}$' then
    return 'bad_signature';
  end if;
  expected := 'v1,' || encode(extensions.hmac(
    convert_to(p_event_id || '.' || p_timestamp || '.' || p_payload, 'UTF8'),
    decode(substr(signing, 7), 'base64'), 'sha256'), 'base64');
  if not expected = any (string_to_array(p_signature, ' '))
     or abs(extract(epoch from clock_timestamp()) - p_timestamp::bigint) > 300 then
    return 'bad_signature';
  end if;

  begin
    body := p_payload::jsonb;
    happened := (body ->> 'created_at')::timestamptz;
  exception when others then
    return 'bad_event';
  end;
  kind := case body ->> 'type'
    when 'email.sent' then 'sent'
    when 'email.delivered' then 'delivered'
    when 'email.delivery_delayed' then 'delayed'
    when 'email.bounced' then 'bounced'
    when 'email.complained' then 'complained'
    when 'email.failed' then 'failed'
    when 'email.suppressed' then 'suppressed'
  end;
  message := body -> 'data' ->> 'email_id';
  if kind is null or message is null or happened is null then
    return 'ignored';
  end if;
  -- Tags arrive as an object, or as a list of names and values.
  tags := body -> 'data' -> 'tags';
  tagged := case jsonb_typeof(tags)
    when 'object' then tags ->> 'report_send'
    when 'array' then (select t ->> 'value' from jsonb_array_elements(tags) t
                        where t ->> 'name' = 'report_send' limit 1)
  end;
  insert into public.email_events (event_id, message_id, kind, detail, at, send_id)
  values (p_event_id, message, kind, left(body -> 'data' -> 'bounce' ->> 'message', 500), happened,
          case when tagged ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
               then tagged::uuid end)
  on conflict (event_id) do nothing;
  return 'recorded';
end $$;

-- ------------------------------------------------------------------ Sending

drop function public.claim_send(uuid);
drop function private.claim_send(uuid);
drop function public.record_send_accepted(uuid, text);
drop function private.record_send_accepted(uuid, text);
drop function public.record_send_failure(uuid, text, boolean);
drop function private.record_send_failure(uuid, text, boolean);
drop function public.resolve_send(uuid, boolean, text);
drop function private.resolve_send(uuid, boolean, text);

/* As before, and only for a caller who can also record what comes of it. */
create function private.claim_send(p_send_id uuid, p_proof text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  target public.report_sends;
begin
  perform private.require_admin();
  if not private.proves('claim.' || p_send_id, p_proof) then
    return jsonb_build_object('result', 'not_set_up');
  end if;
  select * into target from public.report_sends s where s.id = p_send_id for update;
  if not found or target.status <> 'sending' then
    return jsonb_build_object('result', 'gone');
  end if;
  if target.attempt_open and target.last_attempt_at > clock_timestamp() - interval '1 minute' then
    return jsonb_build_object('result', 'busy');
  end if;
  if target.first_attempt_at < clock_timestamp() - interval '23 hours' then
    return jsonb_build_object('result', 'expired');
  end if;
  -- A retry may be the first time the email really leaves, so it is checked again.
  if target.attempts > 0 and exists (
    select 1 from public.report_send_items i
     where i.send_id = p_send_id
       and coalesce(private.lead_problem(i.lead_id),
                    private.company_problem(i.lead_id, target.company_id, clock_timestamp()))
           is not null
  ) then
    return jsonb_build_object('result', 'held');
  end if;
  update public.report_sends set
    attempts = attempts + 1, attempt_open = true,
    first_attempt_at = coalesce(first_attempt_at, clock_timestamp()),
    last_attempt_at = clock_timestamp(),
    uncertain_before = may_have_left, may_have_left = true
   where id = p_send_id;
  return jsonb_build_object(
    'result', 'claimed', 'to', target.recipient_email, 'subject', target.subject,
    'html', target.html, 'text', target.body_text);
end $$;

/* The provider accepted the email. Returns sent or gone. */
create function private.record_send_accepted(p_send_id uuid, p_message_id text, p_proof text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  target public.report_sends;
begin
  perform private.require_admin();
  if private.is_blank(p_message_id)
     or not private.proves('accepted.' || p_send_id || '.' || p_message_id, p_proof) then
    raise exception 'Only the email service can confirm a send'
      using errcode = 'insufficient_privilege';
  end if;
  select * into target from public.report_sends s where s.id = p_send_id for update;
  if not found or target.status = 'failed' or target.attempts = 0 then
    return 'gone';
  end if;
  if target.status = 'sent' then
    return 'sent';
  end if;
  perform private.deliver_send(p_send_id, clock_timestamp(), p_message_id);
  return 'sent';
end $$;

/* As before, for the attempt that is running and no other. */
create function private.record_send_failure(
  p_send_id uuid, p_error text, p_rejected boolean, p_proof text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  target public.report_sends;
  failed boolean;
begin
  perform private.require_admin();
  if p_rejected is null
     or not private.proves('failed.' || p_send_id || '.' || p_rejected::text, p_proof) then
    raise exception 'Only the sender can record a failed attempt'
      using errcode = 'insufficient_privilege';
  end if;
  select * into target from public.report_sends s where s.id = p_send_id for update;
  if not found or target.status <> 'sending' or not target.attempt_open then
    return 'gone';
  end if;
  -- Signed news of acceptance outweighs a refusal.
  failed := p_rejected and not target.uncertain_before
    and not exists (select 1 from private.acceptance_of(p_send_id));
  update public.report_sends set
    status = case when failed then 'failed' else 'sending' end,
    attempt_open = false, last_error = left(p_error, 500),
    may_have_left = case when p_rejected then target.uncertain_before else true end
   where id = p_send_id;
  if failed then
    perform private.release_assignments(null, target.company_id);
    return 'failed';
  end if;
  return 'unconfirmed';
end $$;

/*
 * An admin settles an unconfirmed send, saying what happened and how they
 * checked. Sent needs the provider's signed notification for this send, and is
 * timed at the last attempt. Not sent is refused when such a notification
 * exists. Returns saved, busy, gone, no_evidence or accepted.
 */
create function private.resolve_send(
  p_send_id uuid, p_sent boolean, p_note text, p_evidence text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  target public.report_sends;
  proof record;
  note text := btrim(coalesce(p_note, ''), e' \t\r\n');
  checked text := btrim(coalesce(p_evidence, ''), e' \t\r\n');
begin
  perform private.require_admin();
  if p_sent is null or private.is_blank(note) or private.is_blank(checked)
     or length(note) > 500 or length(checked) > 500 then
    raise exception 'Say what happened and how you checked, in up to 500 characters each'
      using errcode = 'check_violation';
  end if;
  select * into target from public.report_sends s where s.id = p_send_id for update;
  if not found or target.status <> 'sending' then
    return 'gone';
  end if;
  if target.attempt_open and target.last_attempt_at > clock_timestamp() - interval '1 minute' then
    return 'busy';
  end if;
  select * into proof from private.acceptance_of(p_send_id);
  if p_sent and (proof.event_id is null or target.last_attempt_at is null) then
    return 'no_evidence';
  end if;
  if not p_sent and proof.event_id is not null then
    return 'accepted';
  end if;
  update public.report_sends set
    resolution_note = note, resolution_evidence = checked,
    resolution_event_id = proof.event_id,
    resolved_by_email = coalesce((select u.email from public.users u where u.id = auth.uid()), '')
   where id = p_send_id;
  if p_sent then
    perform private.deliver_send(p_send_id, target.last_attempt_at, proof.message_id);
  else
    update public.report_sends set status = 'failed', attempt_open = false where id = p_send_id;
    perform private.release_assignments(null, target.company_id);
  end if;
  return 'saved';
end $$;

-- ------------------------------------------------------------------ Wrappers

create function public.set_sending_secret(p_secret text) returns void
language sql security invoker set search_path = '' as $$
  select private.set_sending_secret(p_secret);
$$;
create function public.sending_ready(p_proof text) returns boolean
language sql stable security invoker set search_path = '' as $$
  select private.sending_ready(p_proof);
$$;
create function public.claim_send(p_send_id uuid, p_proof text) returns jsonb
language sql security invoker set search_path = '' as $$
  select private.claim_send(p_send_id, p_proof);
$$;
create function public.record_send_accepted(p_send_id uuid, p_message_id text, p_proof text)
returns text language sql security invoker set search_path = '' as $$
  select private.record_send_accepted(p_send_id, p_message_id, p_proof);
$$;
create function public.record_send_failure(
  p_send_id uuid, p_error text, p_rejected boolean, p_proof text
) returns text language sql security invoker set search_path = '' as $$
  select private.record_send_failure(p_send_id, p_error, p_rejected, p_proof);
$$;
create function public.resolve_send(p_send_id uuid, p_sent boolean, p_note text, p_evidence text)
returns text language sql security invoker set search_path = '' as $$
  select private.resolve_send(p_send_id, p_sent, p_note, p_evidence);
$$;

revoke execute on function
  private.set_sending_secret(text), private.proves(text, text), private.sending_ready(text),
  private.acceptance_of(uuid), private.claim_send(uuid, text),
  private.record_send_accepted(uuid, text, text),
  private.record_send_failure(uuid, text, boolean, text),
  private.resolve_send(uuid, boolean, text, text),
  public.set_sending_secret(text), public.sending_ready(text), public.claim_send(uuid, text),
  public.record_send_accepted(uuid, text, text),
  public.record_send_failure(uuid, text, boolean, text),
  public.resolve_send(uuid, boolean, text, text)
from public, anon, authenticated;

grant execute on function
  private.sending_ready(text), private.claim_send(uuid, text),
  private.record_send_accepted(uuid, text, text),
  private.record_send_failure(uuid, text, boolean, text),
  private.resolve_send(uuid, boolean, text, text),
  public.sending_ready(text), public.claim_send(uuid, text),
  public.record_send_accepted(uuid, text, text),
  public.record_send_failure(uuid, text, boolean, text),
  public.resolve_send(uuid, boolean, text, text)
to authenticated;

grant execute on function
  private.set_sending_secret(text), public.set_sending_secret(text)
to service_role;
