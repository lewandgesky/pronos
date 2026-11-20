-- M4: device sessions (§7.6), database access check on every VIP read (INV-15), session claim
-- after payment, account recovery by one-time code (O-05).

-- Sessions ---------------------------------------------------------------------------------------
-- INV-13: at most max_devices active sessions; the subscriber row is locked so concurrent logins
-- cannot both slip under the limit.
create function fn_create_session(p_phone_hash bytea, p_label text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_banned timestamptz;
  v_found  boolean;
  v_max    integer := public.fn_setting_int('max_devices');
  v_id     uuid;
begin
  select true, banned_at into v_found, v_banned
  from public.subscriptions where phone_hash = p_phone_hash for update;
  if v_found is null then
    raise exception 'no_subscription' using errcode = 'P0001';
  end if;
  if v_banned is not null then
    raise exception 'banned' using errcode = 'P0001';
  end if;

  update public.device_sessions
     set revoked_at = now()
   where id in (
     select id from public.device_sessions
      where phone_hash = p_phone_hash and revoked_at is null
      order by created_at desc, id desc
      offset greatest(v_max - 1, 0)
   );

  insert into public.device_sessions (phone_hash, label)
  values (p_phone_hash, left(nullif(btrim(p_label), ''), 80))
  returning id into v_id;
  return v_id;
end;
$$;

-- INV-15: status of a session, read from the database on every protected call.
-- ok | revoked | banned | expired | unknown. Refreshes last_seen_at at most every 10 minutes.
create function fn_session_access(p_session uuid)
returns table (status text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_revoked timestamptz;
  v_seen    timestamptz;
  v_phone   bytea;
  v_banned  timestamptz;
  v_expires timestamptz;
begin
  select d.revoked_at, d.last_seen_at, d.phone_hash into v_revoked, v_seen, v_phone
  from public.device_sessions d where d.id = p_session;
  if v_phone is null then
    return query select 'unknown'::text, null::timestamptz;
    return;
  end if;
  select sub.banned_at, sub.expires_at into v_banned, v_expires
  from public.subscriptions sub where sub.phone_hash = v_phone;

  if v_revoked is not null then
    return query select 'revoked'::text, v_expires;
  elsif v_banned is not null then
    return query select 'banned'::text, v_expires;
  elsif now() >= v_expires + make_interval(hours => public.fn_setting_int('grace_hours')) then
    return query select 'expired'::text, v_expires;
  else
    if v_seen < now() - interval '10 minutes' then
      update public.device_sessions set last_seen_at = now() where id = p_session;
    end if;
    return query select 'ok'::text, v_expires;
  end if;
end;
$$;

create function fn_list_devices(p_session uuid)
returns table (id uuid, label text, created_at timestamptz, last_seen_at timestamptz, is_current boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.label, d.created_at, d.last_seen_at, d.id = p_session
  from public.device_sessions d
  where d.revoked_at is null
    and d.phone_hash = (select phone_hash from public.device_sessions where id = p_session)
  order by d.created_at
$$;

-- Revokes one of the caller's own devices. Returns false for anything else (no information leak).
create function fn_revoke_device(p_session uuid, p_device uuid) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.device_sessions
     set revoked_at = now()
   where id = p_device
     and revoked_at is null
     and phone_hash = (select phone_hash from public.device_sessions where id = p_session and revoked_at is null);
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

-- Plan of the latest confirmed payment, for GET /api/me.
create function fn_current_plan(p_session uuid) returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.plan::text from public.payments p
  where p.phone_hash = (select phone_hash from public.device_sessions where id = p_session)
    and p.status = 'confirmed'
  order by p.confirmed_at desc
  limit 1
$$;

-- Session claim after payment (§7.6): the first status poll after confirmation creates the
-- session; afterwards the same order creates nothing (account recovery instead).
create function fn_claim_payment_session(p_order uuid, p_label text)
returns table (result text, session_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status  public.payment_status;
  v_claimed timestamptz;
  v_phone   bytea;
begin
  select status, claimed_at, phone_hash into v_status, v_claimed, v_phone
  from public.payments where order_id = p_order for update;
  if v_status is null then
    return query select 'unknown_order'::text, null::uuid;
    return;
  end if;
  if v_status <> 'confirmed' then
    return query select 'not_confirmed'::text, null::uuid;
    return;
  end if;
  if v_claimed is not null then
    return query select 'already_claimed'::text, null::uuid;
    return;
  end if;
  update public.payments set claimed_at = now() where order_id = p_order;
  return query select 'created'::text, public.fn_create_session(v_phone, p_label);
end;
$$;

-- Account recovery (O-05) -------------------------------------------------------------------------
-- The code is never stored: only HMAC(pepper, challenge id + code), computed by the BFF.
create table recovery_challenges (
  id          uuid primary key default gen_random_uuid(),
  phone_hash  bytea not null check (octet_length(phone_hash) = 32),
  code_hash   bytea not null check (octet_length(code_hash) = 32),
  attempts    smallint not null default 0 check (attempts >= 0),
  expires_at  timestamptz not null,
  consumed_at timestamptz,
  created_at  timestamptz not null default now()
);
create index on recovery_challenges (phone_hash, created_at desc);

alter table recovery_challenges enable row level security;
alter table recovery_challenges force row level security;
revoke all on recovery_challenges from anon, authenticated;

create function fn_recovery_start(p_phone_hash bytea, p_code_hash bytea) returns uuid
language sql
security definer
set search_path = ''
as $$
  insert into public.recovery_challenges (phone_hash, code_hash, expires_at)
  values (p_phone_hash, p_code_hash, now() + interval '10 minutes')
  returning id
$$;

-- invalid | created (+ session id). Five attempts, ten minutes, single use; a session is opened
-- only for an existing, non-banned subscriber.
create function fn_recovery_verify(p_challenge uuid, p_code_hash bytea, p_label text)
returns table (result text, session_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ch public.recovery_challenges%rowtype;
begin
  select * into v_ch from public.recovery_challenges where id = p_challenge for update;
  if not found or v_ch.consumed_at is not null or v_ch.expires_at < now() or v_ch.attempts >= 5 then
    return query select 'invalid'::text, null::uuid;
    return;
  end if;
  if v_ch.code_hash <> p_code_hash then
    update public.recovery_challenges set attempts = attempts + 1 where id = p_challenge;
    return query select 'invalid'::text, null::uuid;
    return;
  end if;
  update public.recovery_challenges set consumed_at = now() where id = p_challenge;
  if not exists (select 1 from public.subscriptions where phone_hash = v_ch.phone_hash and banned_at is null) then
    return query select 'invalid'::text, null::uuid;
    return;
  end if;
  return query select 'created'::text, public.fn_create_session(v_ch.phone_hash, p_label);
end;
$$;

create function fn_has_subscription(p_phone_hash bytea) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.subscriptions where phone_hash = p_phone_hash and banned_at is null)
$$;

revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function
  fn_create_session(bytea, text),
  fn_session_access(uuid),
  fn_list_devices(uuid),
  fn_revoke_device(uuid, uuid),
  fn_current_plan(uuid),
  fn_claim_payment_session(uuid, text),
  fn_recovery_start(bytea, bytea),
  fn_recovery_verify(uuid, bytea, text),
  fn_has_subscription(bytea)
to service_role;
