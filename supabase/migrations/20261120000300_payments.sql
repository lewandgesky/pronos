-- M3: payment lifecycle (§7.1), confirmation (§7.2), active subscription (§7.3).
-- Only fn_confirm_payment writes subscriptions (INV-01, checked structurally by pgTAP).

-- Anomalies of the payment flow (amount mismatch, late confirmation, reference mismatch...).
-- §7.2 asks to "log the anomaly"; no table was named, this one holds them for alerts (M8).
create table payment_anomalies (
  id         bigint generated always as identity primary key,
  order_id   uuid references payments(order_id),
  kind       text not null check (kind in ('amount_mismatch', 'late_confirmation',
                                           'reference_mismatch', 'invalid_state', 'unknown_order')),
  details    jsonb not null default '{}',  -- never a phone number (INV-03)
  created_at timestamptz not null default now()
);
create index on payment_anomalies (created_at desc);

alter table payment_anomalies enable row level security;
alter table payment_anomalies force row level security;
revoke all on payment_anomalies from anon, authenticated;

create function fn_log_payment_anomaly(p_order uuid, p_kind text, p_details jsonb) returns void
language sql
set search_path = ''
as $$
  insert into public.payment_anomalies (order_id, kind, details)
  values ((select order_id from public.payments where order_id = p_order), p_kind, coalesce(p_details, '{}'))
$$;

-- Creation (called by the BFF with service_role) -------------------------------------------------
-- The amount is read from `plans` and frozen on the order (INV-05). Unknown or inactive referral
-- codes are ignored silently (§8.1 /c/{code}); the referral itself is applied in M5.
create function fn_create_payment(
  p_phone_hash bytea, p_plan plan_code, p_ref_code text, p_provider text default 'moneyfusion'
) returns table (order_id uuid, amount_xaf integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_amount integer;
  v_ref    text;
begin
  if p_provider not in ('moneyfusion', 'mock') then
    raise exception 'unknown_provider' using errcode = 'P0001';
  end if;
  select price_xaf into v_amount from public.plans where code = p_plan and active;
  if v_amount is null then
    raise exception 'plan_unavailable' using errcode = 'P0001';
  end if;
  select code into v_ref from public.referral_codes where code = upper(btrim(p_ref_code)) and active;

  return query
  insert into public.payments (phone_hash, plan, amount_xaf, ref_code, provider)
  values (p_phone_hash, p_plan, v_amount, v_ref, p_provider)
  returning payments.order_id, payments.amount_xaf;
end;
$$;

create function fn_attach_provider_ref(p_order uuid, p_provider_ref text) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current text;
begin
  select provider_ref into v_current from public.payments where order_id = p_order for update;
  if not found then
    raise exception 'unknown_order' using errcode = 'P0001';
  end if;
  if v_current is not null and v_current <> p_provider_ref then
    raise exception 'provider_ref_already_set' using errcode = 'P0001';
  end if;
  update public.payments set provider_ref = p_provider_ref where order_id = p_order;
end;
$$;

-- Referral extension point (M5). Same transaction as the confirmation; does nothing for now.
create function fn_apply_referral(p_order uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform p_order;
end;
$$;

-- Confirmation (§7.2): one transaction, all or nothing --------------------------------------------
-- Returns: confirmed | already_processed | amount_mismatch | reference_mismatch | invalid_state |
-- unknown_order. Side effects (notifications) happen after the commit, in the caller.
create function fn_confirm_payment(p_order uuid, p_provider_ref text, p_amount_xaf integer)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pay  public.payments%rowtype;
  v_days integer;
begin
  -- 1. Lock the order.
  select * into v_pay from public.payments where order_id = p_order for update;
  if not found then
    insert into public.payment_anomalies (order_id, kind, details)
    values (null, 'unknown_order', jsonb_build_object('order_id', p_order, 'provider_ref', p_provider_ref));
    return 'unknown_order';
  end if;

  -- 2. Idempotence (INV-04).
  if v_pay.status = 'confirmed' then
    return 'already_processed';
  end if;
  if v_pay.status not in ('pending', 'expired') then
    perform public.fn_log_payment_anomaly(p_order, 'invalid_state',
      jsonb_build_object('status', v_pay.status, 'provider_ref', p_provider_ref));
    return 'invalid_state';
  end if;

  -- The provider reference must be the one returned when the payment was created.
  if v_pay.provider_ref is not null and v_pay.provider_ref is distinct from p_provider_ref then
    perform public.fn_log_payment_anomaly(p_order, 'reference_mismatch',
      jsonb_build_object('expected', v_pay.provider_ref, 'received', p_provider_ref));
    return 'reference_mismatch';
  end if;

  -- 3. Amount check (INV-05). Status is left unchanged (pending stays pending, Q-02: expired
  --    stays expired); the anomaly is logged for an alert and manual handling.
  if p_amount_xaf is distinct from v_pay.amount_xaf then
    perform public.fn_log_payment_anomaly(p_order, 'amount_mismatch',
      jsonb_build_object('expected', v_pay.amount_xaf, 'received', p_amount_xaf, 'status', v_pay.status));
    return 'amount_mismatch';
  end if;

  if v_pay.status = 'expired' then
    perform public.fn_log_payment_anomaly(p_order, 'late_confirmation',
      jsonb_build_object('created_at', v_pay.created_at));
  end if;

  -- 4. Mark confirmed.
  update public.payments
     set status = 'confirmed', confirmed_at = now(), provider_ref = coalesce(provider_ref, p_provider_ref)
   where order_id = p_order;

  -- 5. Subscription: new expiry = max(now, current expiry) + duration (T-09).
  select duration_days into v_days from public.plans where code = v_pay.plan;
  insert into public.subscriptions (phone_hash, expires_at)
  values (v_pay.phone_hash, now() + make_interval(days => v_days))
  on conflict (phone_hash) do update
     set expires_at = greatest(public.subscriptions.expires_at, now()) + make_interval(days => v_days);

  -- 6. Referral and commission (M5), same transaction.
  perform public.fn_apply_referral(p_order);

  -- 7.
  return 'confirmed';
end;
$$;

create function fn_fail_payment(p_order uuid, p_provider_ref text) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.payment_status;
  v_ref    text;
begin
  select status, provider_ref into v_status, v_ref from public.payments where order_id = p_order for update;
  if v_status is null then
    return 'unknown_order';
  end if;
  if v_status <> 'pending' then
    return 'already_processed';
  end if;
  if v_ref is not null and v_ref is distinct from p_provider_ref then
    perform public.fn_log_payment_anomaly(p_order, 'reference_mismatch',
      jsonb_build_object('expected', v_ref, 'received', p_provider_ref));
    return 'reference_mismatch';
  end if;
  update public.payments set status = 'failed' where order_id = p_order;
  return 'failed';
end;
$$;

-- Scheduled job expire-pending-payments (§7.7, every 15 minutes).
create function fn_expire_pending_payments() returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.payments
     set status = 'expired'
   where status = 'pending'
     and created_at < now() - make_interval(mins => public.fn_setting_int('pending_payment_ttl_minutes'));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create function fn_payment_status(p_order uuid) returns text
language sql
stable
security definer
set search_path = ''
as $$
  select status::text from public.payments where order_id = p_order
$$;

-- §7.3: active = not banned and now() < expires_at + grace_hours.
create function fn_subscription_active(p_phone_hash bytea) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select banned_at is null
       and now() < expires_at + make_interval(hours => public.fn_setting_int('grace_hours'))
    from public.subscriptions where phone_hash = p_phone_hash), false)
$$;

-- Webhook events: dedupe insert, returns true when the event is new (§8.2).
create function fn_record_webhook_event(p_provider text, p_dedupe_key text, p_payload jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  insert into public.webhook_events (provider, dedupe_key, payload)
  values (p_provider, p_dedupe_key, p_payload)
  on conflict (provider, dedupe_key) do nothing
  returning id into v_id;
  return v_id is not null;
end;
$$;

create function fn_mark_webhook_event(p_provider text, p_dedupe_key text, p_error text) returns void
language sql
security definer
set search_path = ''
as $$
  update public.webhook_events
     set processed_at = now(), error = p_error
   where provider = p_provider and dedupe_key = p_dedupe_key
$$;

-- Privileges: server role only (INV-08). Explicit grants (review M2, I-4).
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function
  fn_create_payment(bytea, plan_code, text, text),
  fn_attach_provider_ref(uuid, text),
  fn_confirm_payment(uuid, text, integer),
  fn_fail_payment(uuid, text),
  fn_expire_pending_payments(),
  fn_payment_status(uuid),
  fn_subscription_active(bytea),
  fn_record_webhook_event(text, text, jsonb),
  fn_mark_webhook_event(text, text, text)
to service_role;
