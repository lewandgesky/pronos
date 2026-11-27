-- M5: referral and commissions (§6.2, §6.4, §7.4). Rates and caps come from referral_codes only.
-- Commissions are created only by fn_apply_referral, called inside fn_confirm_payment (INV-11);
-- their later status changes come from the scheduled jobs, the refund trigger and admin_* payouts.

-- §7.4: choice of the referrer, credited weeks, amount, commission ------------------------------
-- Runs in the transaction of fn_confirm_payment, after the order was locked and marked confirmed.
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
    v_amount := floor(v_pay.amount_xaf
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

-- §7.7 release-commissions (hourly): pending -> available once the retention is over -----------
create function fn_release_commissions() returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.commissions
     set status = 'available'
   where status = 'pending' and available_at <= now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- §7.7 sync-frozen (daily), O-03: ambassadors only. A commission of an ambassador without an
-- active subscription is frozen; it goes back to its normal state when the ambassador is active
-- again. Commissions already attached to a payout are left alone. An ambassador code without an
-- owner number counts as inactive (admin_* requires the number for ambassadors).
create function fn_sync_frozen() returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_frozen   integer;
  v_unfrozen integer;
begin
  with inactive as (
    select rc.code from public.referral_codes rc
    where rc.kind = 'ambassador'
      and (rc.owner_phone_hash is null or not public.fn_subscription_active(rc.owner_phone_hash))
  )
  update public.commissions c
     set status = 'frozen'
   where c.status in ('pending', 'available') and c.payout_id is null
     and c.code in (select code from inactive);
  get diagnostics v_frozen = row_count;

  with active as (
    select rc.code from public.referral_codes rc
    where rc.kind <> 'ambassador'
       or (rc.owner_phone_hash is not null and public.fn_subscription_active(rc.owner_phone_hash))
  )
  update public.commissions c
     set status = case when c.available_at <= now() then 'available' else 'pending' end::public.commission_status
   where c.status = 'frozen'
     and c.code in (select code from active);
  get diagnostics v_unfrozen = row_count;

  return v_frozen + v_unfrozen;
end;
$$;

-- §7.4: a refunded payment voids its commission -------------------------------------------------
-- A commission already attached to a payout is not changed (the money may be gone): an anomaly is
-- logged for manual handling instead.
alter table payment_anomalies drop constraint payment_anomalies_kind_check;
alter table payment_anomalies add constraint payment_anomalies_kind_check
  check (kind in ('amount_mismatch', 'late_confirmation', 'reference_mismatch', 'invalid_state',
                  'unknown_order', 'refund_after_payout'));

create function fn_payments_void_commission() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.commissions
     set status = 'void'
   where payment_order_id = new.order_id and payout_id is null and status <> 'void';
  if exists (select 1 from public.commissions where payment_order_id = new.order_id and payout_id is not null) then
    insert into public.payment_anomalies (order_id, kind, details)
    values (new.order_id, 'refund_after_payout', '{}');
  end if;
  return null;
end;
$$;

create trigger payments_void_commission
  after update of status on payments
  for each row
  when (new.status = 'refunded' and old.status is distinct from 'refunded')
  execute function fn_payments_void_commission();

-- Admin: referral codes (§8.3, super_admin) ----------------------------------------------------
create function fn_referral_code_snapshot(p_code text) returns jsonb
language sql
stable
set search_path = ''
as $$
  -- The owner number hash and the payout contact are never copied into the audit log.
  select to_jsonb(rc) - 'owner_phone_hash' - 'payout_contact_enc'
         || jsonb_build_object('has_owner_phone', rc.owner_phone_hash is not null)
  from public.referral_codes rc where rc.code = p_code
$$;

-- Validates the rate fields of a code for its kind; raises a stable P0001 code otherwise.
create function fn_referral_code_check(
  p_kind text, p_owner_phone_hash bytea, p_first_pct numeric, p_renewal_pct numeric,
  p_first_weekly integer, p_first_monthly integer, p_renewal_weekly integer, p_cap integer
) returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_kind not in ('creator', 'ambassador') then
    raise exception 'invalid_kind' using errcode = 'P0001';
  end if;
  if p_cap is null or p_cap <= 0 then
    raise exception 'invalid_cap' using errcode = 'P0001';
  end if;
  if p_kind = 'creator' and (p_first_pct is null or p_renewal_pct is null
       or p_first_pct < 0 or p_first_pct > 100 or p_renewal_pct < 0 or p_renewal_pct > 100) then
    raise exception 'invalid_rates' using errcode = 'P0001';
  end if;
  if p_kind = 'ambassador' then
    if p_first_weekly is null or p_first_monthly is null or p_renewal_weekly is null
       or p_first_weekly < 0 or p_first_monthly < 0 or p_renewal_weekly < 0 then
      raise exception 'invalid_rates' using errcode = 'P0001';
    end if;
    if p_owner_phone_hash is null then
      raise exception 'owner_phone_required' using errcode = 'P0001';
    end if;
  end if;
end;
$$;

-- p_data: code, owner_name, kind, first_pct, renewal_pct, first_flat_weekly_xaf,
-- first_flat_monthly_xaf, renewal_flat_weekly_xaf, cap_weeks. The owner number arrives already
-- hashed by the admin BFF (INV-03).
create function admin_create_referral_code(
  p_actor uuid, p_aal text, p_ip inet, p_data jsonb, p_owner_phone_hash bytea
) returns text
language plpgsql
set search_path = ''
as $$
declare
  v_code text := upper(btrim(p_data ->> 'code'));
  v_kind text := p_data ->> 'kind';
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin']);
  if v_code is null or v_code !~ '^[A-Z0-9]{3,20}$' then
    raise exception 'invalid_code' using errcode = 'P0001';
  end if;
  if nullif(btrim(p_data ->> 'owner_name'), '') is null then
    raise exception 'owner_name_required' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.referral_codes where code = v_code) then
    raise exception 'code_taken' using errcode = 'P0001';
  end if;
  perform public.fn_referral_code_check(v_kind, p_owner_phone_hash,
    (p_data ->> 'first_pct')::numeric, (p_data ->> 'renewal_pct')::numeric,
    (p_data ->> 'first_flat_weekly_xaf')::integer, (p_data ->> 'first_flat_monthly_xaf')::integer,
    (p_data ->> 'renewal_flat_weekly_xaf')::integer, (p_data ->> 'cap_weeks')::integer);

  insert into public.referral_codes (code, owner_name, kind, owner_phone_hash, first_pct, renewal_pct,
    first_flat_weekly_xaf, first_flat_monthly_xaf, renewal_flat_weekly_xaf, cap_weeks)
  values (v_code, btrim(p_data ->> 'owner_name'), v_kind, p_owner_phone_hash,
    case when v_kind = 'creator' then (p_data ->> 'first_pct')::numeric end,
    case when v_kind = 'creator' then (p_data ->> 'renewal_pct')::numeric end,
    case when v_kind = 'ambassador' then (p_data ->> 'first_flat_weekly_xaf')::integer end,
    case when v_kind = 'ambassador' then (p_data ->> 'first_flat_monthly_xaf')::integer end,
    case when v_kind = 'ambassador' then (p_data ->> 'renewal_flat_weekly_xaf')::integer end,
    (p_data ->> 'cap_weeks')::smallint);

  perform public.fn_admin_audit(p_actor, 'referral_code.create', 'referral_code', v_code, null,
                                public.fn_referral_code_snapshot(v_code), p_ip);
  return v_code;
end;
$$;

-- Updates name, rates, cap and activation. The code and its kind never change (history of
-- commissions); new rates apply to future commissions only.
create function admin_update_referral_code(
  p_actor uuid, p_aal text, p_ip inet, p_code text, p_data jsonb
) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_rc     public.referral_codes%rowtype;
  v_before jsonb;
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin']);
  select * into v_rc from public.referral_codes where code = p_code for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  v_before := public.fn_referral_code_snapshot(p_code);
  if nullif(btrim(p_data ->> 'owner_name'), '') is null then
    raise exception 'owner_name_required' using errcode = 'P0001';
  end if;
  perform public.fn_referral_code_check(v_rc.kind, v_rc.owner_phone_hash,
    (p_data ->> 'first_pct')::numeric, (p_data ->> 'renewal_pct')::numeric,
    (p_data ->> 'first_flat_weekly_xaf')::integer, (p_data ->> 'first_flat_monthly_xaf')::integer,
    (p_data ->> 'renewal_flat_weekly_xaf')::integer, (p_data ->> 'cap_weeks')::integer);

  update public.referral_codes set
    owner_name              = btrim(p_data ->> 'owner_name'),
    first_pct               = case when kind = 'creator' then (p_data ->> 'first_pct')::numeric end,
    renewal_pct             = case when kind = 'creator' then (p_data ->> 'renewal_pct')::numeric end,
    first_flat_weekly_xaf   = case when kind = 'ambassador' then (p_data ->> 'first_flat_weekly_xaf')::integer end,
    first_flat_monthly_xaf  = case when kind = 'ambassador' then (p_data ->> 'first_flat_monthly_xaf')::integer end,
    renewal_flat_weekly_xaf = case when kind = 'ambassador' then (p_data ->> 'renewal_flat_weekly_xaf')::integer end,
    cap_weeks               = (p_data ->> 'cap_weeks')::smallint,
    active                  = coalesce((p_data ->> 'active')::boolean, active)
  where code = p_code;

  perform public.fn_admin_audit(p_actor, 'referral_code.update', 'referral_code', p_code, v_before,
                                public.fn_referral_code_snapshot(p_code), p_ip);
end;
$$;

-- Admin: payouts (§7.4, §8.3, super_admin) -----------------------------------------------------
-- Takes every available commission of the code not yet attached, in one transaction, if their
-- sum reaches min_payout_xaf. The transfer itself is manual in V1 (automated payouts: phase 2).
create function admin_create_payout(p_actor uuid, p_aal text, p_ip inet, p_code text) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_ids   uuid[];
  v_total bigint;
  v_id    uuid;
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin']);
  perform 1 from public.referral_codes where code = p_code for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select array_agg(id), coalesce(sum(amount_xaf), 0) into v_ids, v_total
    from (select id, amount_xaf from public.commissions
          where code = p_code and status = 'available' and payout_id is null
          for update) c;
  if v_total < public.fn_setting_int('min_payout_xaf') or v_total = 0 then
    raise exception 'below_min_payout' using errcode = 'P0001';
  end if;

  insert into public.payouts (code, amount_xaf, created_by)
  values (p_code, v_total::integer, p_actor)
  returning id into v_id;
  update public.commissions set payout_id = v_id where id = any (v_ids);

  perform public.fn_admin_audit(p_actor, 'payout.create', 'payout', v_id::text, null,
    jsonb_build_object('code', p_code, 'amount_xaf', v_total, 'commissions', to_jsonb(v_ids)), p_ip);
  return v_id;
end;
$$;

create function admin_mark_payout_paid(
  p_actor uuid, p_aal text, p_ip inet, p_payout uuid, p_provider_ref text
) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_payout public.payouts%rowtype;
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin']);
  select * into v_payout from public.payouts where id = p_payout for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_payout.status <> 'requested' then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;
  update public.payouts
     set status = 'paid', paid_at = now(), provider_ref = nullif(btrim(p_provider_ref), '')
   where id = p_payout;
  update public.commissions set status = 'paid' where payout_id = p_payout;

  perform public.fn_admin_audit(p_actor, 'payout.mark_paid', 'payout', p_payout::text,
    jsonb_build_object('status', v_payout.status),
    jsonb_build_object('status', 'paid', 'provider_ref', nullif(btrim(p_provider_ref), '')), p_ip);
end;
$$;

-- Admin reads (service_role through the admin BFF guard). Reads are role-checked, not audited;
-- they are fn_admin_* so the T-11 rule (every admin_* write is audited) stays exact.
create function fn_admin_list_referral_codes(p_actor uuid, p_aal text)
returns table (code text, owner_name text, kind text, has_owner_phone boolean, first_pct numeric,
               renewal_pct numeric, first_flat_weekly_xaf integer, first_flat_monthly_xaf integer,
               renewal_flat_weekly_xaf integer, cap_weeks integer, active boolean,
               total_referrals bigint, active_referrals bigint, revenue_xaf bigint,
               pending_xaf bigint, available_xaf bigint, frozen_xaf bigint, paid_xaf bigint,
               payable_xaf bigint)
language plpgsql
stable
set search_path = ''
as $$
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin']);
  return query
  select rc.code, rc.owner_name, rc.kind, rc.owner_phone_hash is not null, rc.first_pct, rc.renewal_pct,
         rc.first_flat_weekly_xaf, rc.first_flat_monthly_xaf, rc.renewal_flat_weekly_xaf,
         rc.cap_weeks::integer, rc.active,
         s.total_referrals, s.active_referrals, s.revenue_xaf,
         s.commissions_pending_xaf, s.commissions_available_xaf, s.commissions_frozen_xaf,
         s.commissions_paid_xaf,
         (select coalesce(sum(c.amount_xaf), 0)::bigint from public.commissions c
           where c.code = rc.code and c.status = 'available' and c.payout_id is null)
  from public.referral_codes rc
  join public.creator_stats s on s.code = rc.code
  order by rc.created_at desc;
end;
$$;

create function fn_admin_list_payouts(p_actor uuid, p_aal text)
returns table (id uuid, code text, amount_xaf integer, status text, provider_ref text,
               created_at timestamptz, paid_at timestamptz, commissions integer)
language plpgsql
stable
set search_path = ''
as $$
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin']);
  return query
  select p.id, p.code, p.amount_xaf, p.status, p.provider_ref, p.created_at, p.paid_at,
         (select count(*)::integer from public.commissions c where c.payout_id = p.id)
  from public.payouts p
  order by p.created_at desc
  limit 200;
end;
$$;

create function fn_admin_list_commissions(p_actor uuid, p_aal text, p_code text)
returns table (id uuid, code text, amount_xaf integer, weeks integer, status text,
               available_at timestamptz, payout_id uuid, created_at timestamptz)
language plpgsql
stable
set search_path = ''
as $$
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin']);
  return query
  select c.id, c.code, c.amount_xaf, c.weeks::integer, c.status::text, c.available_at, c.payout_id, c.created_at
  from public.commissions c
  where p_code is null or c.code = p_code
  order by c.created_at desc
  limit 500;
end;
$$;

-- Public read for /c/{code}: is this an active code? (no other detail leaves the database)
create function fn_referral_code_active(p_code text) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.referral_codes where code = upper(btrim(p_code)) and active)
$$;

-- Privileges: server role only (INV-08).
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function
  fn_apply_referral(uuid),
  fn_release_commissions(),
  fn_sync_frozen(),
  fn_referral_code_active(text),
  admin_create_referral_code(uuid, text, inet, jsonb, bytea),
  admin_update_referral_code(uuid, text, inet, text, jsonb),
  admin_create_payout(uuid, text, inet, text),
  admin_mark_payout_paid(uuid, text, inet, uuid, text),
  fn_admin_list_referral_codes(uuid, text),
  fn_admin_list_payouts(uuid, text),
  fn_admin_list_commissions(uuid, text, text)
to service_role;
