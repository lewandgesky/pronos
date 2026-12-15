-- M5: referral and commissions (§6.2, §6.4, §7.4).
-- T-10: second code ignored, self-referral refused, cap respected, rounding down, the six examples
-- of the §7.4 table reproduced. T-01 complete: ten deliveries, one activation and one commission.
-- Also: release-commissions, sync-frozen (O-03), void on refund, payouts, admin codes (audited).
begin;
create extension if not exists pgtap with schema extensions;

select plan(53);

create function pg_temp.phone(p_n int) returns bytea language sql as $$
  select decode(lpad(to_hex(p_n), 64, '0'), 'hex')
$$;
-- Creates an order and confirms it with the right amount; returns the order id.
create function pg_temp.pay(p_n int, p_plan plan_code, p_code text) returns uuid language plpgsql as $$
declare
  v_id uuid;
  v_amount integer;
begin
  select order_id, amount_xaf into v_id, v_amount from public.fn_create_payment(pg_temp.phone(p_n), p_plan, p_code);
  perform public.fn_confirm_payment(v_id, 'tok_' || v_id, v_amount);
  return v_id;
end $$;
-- Commission amount created by an order (null when none).
create function pg_temp.com(p_order uuid) returns integer language sql as $$
  select amount_xaf from public.commissions where payment_order_id = p_order
$$;
create function pg_temp.credited(p_n int) returns integer language sql as $$
  select weeks_credited::int from public.referrals where referred_phone_hash = pg_temp.phone(p_n)
$$;
create temp table orders (name text primary key, id uuid not null);

-- Codes of the §7.4 table: creator 25 % then 10 %, cap 6; ambassador 150/600 then 100, cap 8.
insert into public.referral_codes (code, owner_name, kind, owner_phone_hash, first_pct, renewal_pct, cap_weeks) values
  ('CREA', 'Creator A', 'creator', pg_temp.phone(100), 25, 10, 6),
  ('CREB', 'Creator B', 'creator', null, 25, 10, 6),
  ('ROUND', 'Rounding', 'creator', null, 33.33, 10, 6);
insert into public.referral_codes (code, owner_name, kind, owner_phone_hash,
  first_flat_weekly_xaf, first_flat_monthly_xaf, renewal_flat_weekly_xaf, cap_weeks) values
  ('AMBA', 'Ambassador A', 'ambassador', pg_temp.phone(200), 150, 600, 100, 8);

-- §7.4 examples ----------------------------------------------------------------------------------
insert into orders values ('c_w1', pg_temp.pay(1, 'weekly', 'CREA'));
select is(pg_temp.com((select id from orders where name = 'c_w1')), 150, 'T-10: creator, weekly 600, first payment = 150');
insert into orders values ('c_w2', pg_temp.pay(1, 'weekly', 'CREB'));
select is(pg_temp.com((select id from orders where name = 'c_w2')), 60, 'T-10: creator, weekly 600, renewal = 60');
select is((select code from public.commissions where payment_order_id = (select id from orders where name = 'c_w2')),
  'CREA', 'T-10: a second code is ignored, the referrer stays the first one (INV-12)');
select is((select referrer_code from public.referrals where referred_phone_hash = pg_temp.phone(1)), 'CREA',
  'T-10: the referral row keeps the first referrer');

insert into orders values ('c_m1', pg_temp.pay(2, 'monthly', 'CREA'));
select is(pg_temp.com((select id from orders where name = 'c_m1')), 500, 'T-10: creator, monthly 2000, first payment (w = 4) = 500');
select is(pg_temp.credited(2), 4, 'the monthly first payment credits 4 weeks (O-01, O-02)');
insert into orders values ('c_m2', pg_temp.pay(2, 'monthly', null));
select is(pg_temp.com((select id from orders where name = 'c_m2')), 100, 'T-10: creator, monthly renewed right after (remaining 2, w = 2) = 100');
select is((select weeks::int from public.commissions where payment_order_id = (select id from orders where name = 'c_m2')), 2,
  'the commission records the 2 credited weeks');
select is(pg_temp.credited(2), 6, 'the cap of 6 weeks is reached');
insert into orders values ('c_m3', pg_temp.pay(2, 'weekly', 'CREA'));
select is(pg_temp.com((select id from orders where name = 'c_m3')), null, 'T-10: cap reached, no commission');
select is(pg_temp.credited(2), 6, 'T-10: weeks_credited never exceeds the cap');

insert into orders values ('a_w1', pg_temp.pay(3, 'weekly', 'AMBA'));
select is(pg_temp.com((select id from orders where name = 'a_w1')), 150, 'T-10: ambassador, weekly, first payment = 150');
insert into orders values ('a_w2', pg_temp.pay(3, 'weekly', null));
select is(pg_temp.com((select id from orders where name = 'a_w2')), 100, 'T-10: ambassador, weekly, renewal = 100');
insert into orders values ('a_m1', pg_temp.pay(4, 'monthly', 'AMBA'));
select is(pg_temp.com((select id from orders where name = 'a_m1')), 600, 'T-10: ambassador, monthly, first payment = 600');
insert into orders values ('a_m2', pg_temp.pay(4, 'monthly', null));
select is(pg_temp.com((select id from orders where name = 'a_m2')), 400, 'T-10: ambassador, monthly, renewal (w = 4) = 400');

-- Rounding down: 600 x 33.33 % = 199.98 -> 199
insert into orders values ('r1', pg_temp.pay(5, 'weekly', 'ROUND'));
select is(pg_temp.com((select id from orders where name = 'r1')), 199, 'T-10: amounts are rounded down (199.98 -> 199)');

-- Self-referral, no code, inactive code ----------------------------------------------------------
insert into orders values ('self', pg_temp.pay(100, 'weekly', 'CREA'));
select is(pg_temp.com((select id from orders where name = 'self')), null, 'T-10: self-referral gives no commission (INV-12)');
select is((select count(*)::int from public.referrals where referred_phone_hash = pg_temp.phone(100)), 0,
  'T-10: and creates no referral row');
insert into orders values ('none', pg_temp.pay(6, 'weekly', null));
select is(pg_temp.com((select id from orders where name = 'none')), null, 'no code, no referral: no commission');
update public.referral_codes set active = false where code = 'CREB';
insert into orders values ('inactive', pg_temp.pay(7, 'weekly', 'CREB'));
select is((select count(*)::int from public.referrals where referred_phone_hash = pg_temp.phone(7)), 0,
  'an inactive code creates no referral');

-- Commission fields -----------------------------------------------------------------------------
select results_eq(
  $$ select c.status::text, c.weeks::int, c.available_at = p.confirmed_at + interval '7 days'
     from public.commissions c join public.payments p on p.order_id = c.payment_order_id
     where c.payment_order_id = (select id from orders where name = 'c_w1') $$,
  $$ values ('pending', 1, true) $$,
  'a commission is created pending, available after commission_retention_days');

-- T-01 complete: replay x10 -> one activation, one commission ----------------------------------
insert into orders select 't01', order_id from public.fn_create_payment(pg_temp.phone(8), 'weekly', 'CREA');
select is(
  (select array_agg(r order by r) from (select public.fn_confirm_payment((select id from orders where name = 't01'), 'tok_t01', 600) r
                             from generate_series(1, 10)) x),
  array['already_processed', 'already_processed', 'already_processed', 'already_processed', 'already_processed',
        'already_processed', 'already_processed', 'already_processed', 'already_processed', 'confirmed'],
  'T-01: ten deliveries, one confirmation');
select is((select count(*)::int from public.commissions where payment_order_id = (select id from orders where name = 't01')), 1,
  'T-01: exactly one commission (INV-11)');
select is(pg_temp.credited(8), 1, 'T-01: the weeks are credited once');

-- Structural: commissions are created only by fn_apply_referral, called only by fn_confirm_payment
select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosrc ~* 'insert\s+into\s+public\.commissions'
       and p.proname <> 'fn_apply_referral' $$,
  'INV-11: only fn_apply_referral inserts commissions');
select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prosrc like '%fn_apply_referral(%'
       and p.proname <> 'fn_confirm_payment' $$,
  'INV-11: only fn_confirm_payment applies the referral');

-- release-commissions -------------------------------------------------------------------------
update public.commissions set available_at = now() - interval '1 minute'
 where payment_order_id in (select id from orders where name in ('c_w1', 'c_w2', 'c_m1', 'c_m2'));
select is(public.fn_release_commissions(), 4, 'release-commissions makes due commissions available');
select is((select count(*)::int from public.commissions where code = 'CREA' and status = 'available'), 4, 'four are available');
select is(public.fn_release_commissions(), 0, 'release-commissions is idempotent');

-- sync-frozen (O-03: ambassadors only) -------------------------------------------------------
select is(public.fn_sync_frozen(), 4, 'sync-frozen freezes the commissions of an ambassador without an active subscription');
select is((select count(*)::int from public.commissions where code = 'AMBA' and status = 'frozen'), 4, 'all AMBA commissions are frozen');
select is((select count(*)::int from public.commissions where code = 'CREA' and status = 'frozen'), 0, 'O-03: creators are never frozen');
insert into public.subscriptions (phone_hash, expires_at) values (pg_temp.phone(200), now() + interval '5 days');
update public.commissions set available_at = now() - interval '1 minute'
 where payment_order_id = (select id from orders where name = 'a_w1');
select is(public.fn_sync_frozen(), 4, 'sync-frozen unfreezes when the ambassador is active again');
select results_eq(
  $$ select status::text, count(*)::int from public.commissions where code = 'AMBA' group by status order by 1 $$,
  $$ values ('available', 1), ('pending', 3) $$,
  'unfrozen commissions go back to their normal state (available if due, else pending)');

-- Void on refund ------------------------------------------------------------------------------
update public.payments set status = 'refunded' where order_id = (select id from orders where name = 'a_w2');
select is((select status::text from public.commissions where payment_order_id = (select id from orders where name = 'a_w2')),
  'void', 'a refunded payment voids its commission');

-- creator_stats view --------------------------------------------------------------------------
select results_eq(
  $$ select total_referrals::int, commissions_available_xaf::int from public.creator_stats where code = 'CREA' $$,
  $$ values (3, 810) $$,
  'creator_stats sums referrals and commissions by status');

-- Admin: referral codes (super_admin, audited) -------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000001', 'super@test.local'),
  ('00000000-0000-4000-a000-000000000002', 'editor@test.local');
insert into public.admin_users (user_id, role) values
  ('00000000-0000-4000-a000-000000000001', 'super_admin'),
  ('00000000-0000-4000-a000-000000000002', 'editor');

select lives_ok($$ select public.admin_create_referral_code('00000000-0000-4000-a000-000000000001', 'aal2', null,
  jsonb_build_object('code', 'NEWC', 'owner_name', 'New creator', 'kind', 'creator',
                     'first_pct', 20, 'renewal_pct', 5, 'cap_weeks', 4), null) $$,
  'a super admin creates a creator code');
select is((select count(*)::int from public.admin_audit_log where action = 'referral_code.create' and entity_id = 'NEWC'), 1,
  'the creation is audited');
select throws_ok($$ select public.admin_create_referral_code('00000000-0000-4000-a000-000000000002', 'aal2', null,
  jsonb_build_object('code', 'EDIT', 'owner_name', 'x', 'kind', 'creator', 'first_pct', 20, 'renewal_pct', 5, 'cap_weeks', 4), null) $$,
  '42501', 'forbidden', 'an editor cannot create a code');
select throws_ok($$ select public.admin_create_referral_code('00000000-0000-4000-a000-000000000001', 'aal1', null,
  jsonb_build_object('code', 'AAL1', 'owner_name', 'x', 'kind', 'creator', 'first_pct', 20, 'renewal_pct', 5, 'cap_weeks', 4), null) $$,
  '42501', 'mfa_required', 'MFA is required');
select throws_ok($$ select public.admin_create_referral_code('00000000-0000-4000-a000-000000000001', 'aal2', null,
  jsonb_build_object('code', 'AMBX', 'owner_name', 'x', 'kind', 'ambassador', 'first_flat_weekly_xaf', 150,
                     'first_flat_monthly_xaf', 600, 'renewal_flat_weekly_xaf', 100, 'cap_weeks', 8), null) $$,
  'P0001', 'owner_phone_required', 'an ambassador code needs the owner phone (sync-frozen checks it)');
select throws_ok($$ select public.admin_create_referral_code('00000000-0000-4000-a000-000000000001', 'aal2', null,
  jsonb_build_object('code', 'CREA', 'owner_name', 'x', 'kind', 'creator', 'first_pct', 20, 'renewal_pct', 5, 'cap_weeks', 4), null) $$,
  'P0001', 'code_taken', 'a code is unique');
select lives_ok($$ select public.admin_update_referral_code('00000000-0000-4000-a000-000000000001', 'aal2', null, 'NEWC',
  jsonb_build_object('owner_name', 'Renamed', 'first_pct', 20, 'renewal_pct', 8, 'cap_weeks', 6, 'active', false)) $$,
  'a super admin updates a code');
select results_eq(
  $$ select owner_name, renewal_pct, cap_weeks::int, active from public.referral_codes where code = 'NEWC' $$,
  $$ values ('Renamed', 8.00::numeric(5,2), 6, false) $$,
  'the update is applied');
select results_eq(
  $$ select before_data ->> 'active', after_data ->> 'active' from public.admin_audit_log
     where action = 'referral_code.update' and entity_id = 'NEWC' $$,
  $$ values ('true', 'false') $$,
  'the update is audited with before and after');

-- Admin: payouts --------------------------------------------------------------------------------
select throws_ok($$ select public.admin_create_payout('00000000-0000-4000-a000-000000000001', 'aal2', null, 'AMBA') $$,
  'P0001', 'below_min_payout', 'no payout under min_payout_xaf (150 available < 3000)');
update public.settings set value = '500' where key = 'min_payout_xaf';
select throws_ok($$ select public.admin_create_payout('00000000-0000-4000-a000-000000000002', 'aal2', null, 'CREA') $$,
  '42501', 'forbidden', 'an editor cannot create a payout');
insert into orders select 'payout', public.admin_create_payout('00000000-0000-4000-a000-000000000001', 'aal2', null, 'CREA');
select results_eq(
  $$ select p.amount_xaf, p.status, count(c.id)::int from public.payouts p
     join public.commissions c on c.payout_id = p.id
     where p.id = (select id from orders where name = 'payout') group by p.amount_xaf, p.status $$,
  $$ values (810, 'requested', 4) $$,
  'a payout takes every available commission of the code in one transaction');
select throws_ok($$ select public.admin_create_payout('00000000-0000-4000-a000-000000000001', 'aal2', null, 'CREA') $$,
  'P0001', 'below_min_payout', 'commissions already attached are not paid twice');
select lives_ok($$ select public.admin_mark_payout_paid('00000000-0000-4000-a000-000000000001', 'aal2', null,
  (select id from orders where name = 'payout'), 'MF-REF-1') $$, 'the payout is marked paid');
select results_eq(
  $$ select status, paid_at is not null, provider_ref,
            (select count(*)::int from public.commissions c where c.payout_id = p.id and c.status = 'paid')
     from public.payouts p where id = (select id from orders where name = 'payout') $$,
  $$ values ('paid', true, 'MF-REF-1', 4) $$,
  'the payout and its commissions are paid');
select throws_ok($$ select public.admin_mark_payout_paid('00000000-0000-4000-a000-000000000001', 'aal2', null,
  (select id from orders where name = 'payout'), 'MF-REF-2') $$,
  'P0001', 'invalid_state', 'a payout is paid only once');
select is((select count(*)::int from public.admin_audit_log where action in ('payout.create', 'payout.mark_paid')), 2,
  'payout actions are audited');

select * from finish();
rollback;
