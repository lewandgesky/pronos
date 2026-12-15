-- Payment provider change (decision 2026-12-15): Fapshi direct pay replaces MoneyFusion and the
-- fixed-IP relay. See docs/OPEN_QUESTIONS.md Q-43 to Q-46 and docs/runbooks/fapshi.md.
--
-- 1. New orders are created for 'fapshi' (or 'mock' in CI). Existing rows keep their provider.
-- 2. Fapshi keeps a 3 % fee: the amount paid (checked against the plan price, INV-05) and the
--    amount received (`revenue`) differ. The net is stored on the order.
-- 3. Creator commissions (percentages) are computed on the net amount received (decision
--    2026-12-15). Ambassador commissions are flat amounts and do not change.

alter table payments alter column provider set default 'fapshi';
alter table payments
  add column net_amount_xaf integer
    check (net_amount_xaf is null or (net_amount_xaf >= 0 and net_amount_xaf <= amount_xaf));

-- Creation: same signature, new default provider and allowed list --------------------------------
create or replace function fn_create_payment(
  p_phone_hash bytea, p_plan plan_code, p_ref_code text, p_provider text default 'fapshi'
) returns table (order_id uuid, amount_xaf integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_amount integer;
  v_ref    text;
begin
  if p_provider not in ('fapshi', 'mock') then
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

-- Confirmation (§7.2) with the net amount ----------------------------------------------------------
-- p_net_xaf: amount received after the provider fee. Null keeps the M3 behaviour (net = amount),
-- used by the mock-free SQL tests; the Fapshi Edge Functions always pass it.
drop function fn_confirm_payment(uuid, text, integer);

create function fn_confirm_payment(
  p_order uuid, p_provider_ref text, p_amount_xaf integer, p_net_xaf integer default null
)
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

  -- 3. Amount check (INV-05): the amount paid must be the plan price frozen on the order, and the
  --    net received must lie between 0 and that amount. Status unchanged on mismatch (Q-02).
  if p_amount_xaf is distinct from v_pay.amount_xaf
     or (p_net_xaf is not null and (p_net_xaf < 0 or p_net_xaf > v_pay.amount_xaf)) then
    perform public.fn_log_payment_anomaly(p_order, 'amount_mismatch',
      jsonb_build_object('expected', v_pay.amount_xaf, 'received', p_amount_xaf,
                         'net', p_net_xaf, 'status', v_pay.status));
    return 'amount_mismatch';
  end if;

  if v_pay.status = 'expired' then
    perform public.fn_log_payment_anomaly(p_order, 'late_confirmation',
      jsonb_build_object('created_at', v_pay.created_at));
  end if;

  -- 4. Mark confirmed.
  update public.payments
     set status = 'confirmed', confirmed_at = now(),
         provider_ref = coalesce(provider_ref, p_provider_ref),
         net_amount_xaf = coalesce(p_net_xaf, amount_xaf)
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

-- §7.4 with the decision of 2026-12-15: creator percentages apply to the net amount received ----
create or replace function fn_apply_referral(p_order uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pay        public.payments%rowtype;
  v_ref        public.referrals%rowtype;
  v_rc         public.referral_codes%rowtype;
  v_plan_weeks integer;
  v_remaining  integer;
  v_weeks      integer;
  v_amount     integer;
  v_first      boolean;
begin
  select * into v_pay from public.payments where order_id = p_order;
  if not found or v_pay.status <> 'confirmed' then
    return;
  end if;

  -- One phone number, one referrer for life (INV-12): an existing referral wins over the code of
  -- the payment. The row is locked so parallel confirmations credit the weeks one after the other.
  select * into v_ref from public.referrals where referred_phone_hash = v_pay.phone_hash for update;
  if not found then
    if v_pay.ref_code is null then
      return;
    end if;
    select * into v_rc from public.referral_codes where code = v_pay.ref_code and active;
    -- Self-referral refused (INV-12).
    if not found or v_rc.owner_phone_hash is not distinct from v_pay.phone_hash then
      return;
    end if;
    -- Q-01: a parallel confirmation of the same number may insert first; then we take its row.
    insert into public.referrals (referred_phone_hash, referrer_code)
    values (v_pay.phone_hash, v_rc.code)
    on conflict (referred_phone_hash) do nothing;
    select * into v_ref from public.referrals where referred_phone_hash = v_pay.phone_hash for update;
  end if;

  select * into v_rc from public.referral_codes where code = v_ref.referrer_code;
  v_remaining := v_rc.cap_weeks - v_ref.weeks_credited;
  if v_remaining <= 0 then
    return;
  end if;
  select plan_weeks into v_plan_weeks from public.plans where code = v_pay.plan;
  v_weeks := least(v_plan_weeks, v_remaining);
  v_first := v_ref.weeks_credited = 0;

  -- Exact arithmetic in numeric, rounded down once (§7.4); money stays integer (INV-10).
  if v_rc.kind = 'creator' then
    v_amount := floor(coalesce(v_pay.net_amount_xaf, v_pay.amount_xaf)
                      * (case when v_first then v_rc.first_pct else v_rc.renewal_pct end)
                      * v_weeks / (100 * v_plan_weeks));
  elsif v_first then
    v_amount := floor((case when v_pay.plan = 'weekly' then v_rc.first_flat_weekly_xaf
                            else v_rc.first_flat_monthly_xaf end)::numeric
                      * v_weeks / v_plan_weeks);
  else
    v_amount := v_rc.renewal_flat_weekly_xaf * v_weeks;
  end if;

  insert into public.commissions (payment_order_id, code, amount_xaf, weeks, status, available_at)
  values (p_order, v_rc.code, v_amount, v_weeks, 'pending',
          v_pay.confirmed_at + make_interval(days => public.fn_setting_int('commission_retention_days')));

  update public.referrals
     set weeks_credited = weeks_credited + v_weeks
   where referred_phone_hash = v_pay.phone_hash;
end;
$$;

-- Status poll (payment-verify): the Fapshi transaction id of an order ----------------------------
create function fn_payment_provider_ref(p_order uuid) returns text
language sql
stable
security definer
set search_path = ''
as $$
  select provider_ref from public.payments where order_id = p_order
$$;

-- Privileges: server role only (INV-08).
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function
  fn_create_payment(bytea, plan_code, text, text),
  fn_confirm_payment(uuid, text, integer, integer),
  fn_apply_referral(uuid),
  fn_payment_provider_ref(uuid)
to service_role;
