-- M3: payment creation and confirmation (§7.1, §7.2, §7.3).
-- T-01 (activation part): replay x10 -> one activation. T-02: different amount -> stays pending,
-- anomaly logged. T-09: paying before expiry adds the duration; after expiry starts from now.
-- Also: late confirmation of an expired payment, Q-02, expire job, INV-01 structural check.
begin;
create extension if not exists pgtap with schema extensions;

select plan(32);

create function pg_temp.phone(p_n int) returns bytea language sql as $$
  select decode(lpad(to_hex(p_n), 64, '0'), 'hex')
$$;
create temp table orders (name text primary key, id uuid not null);

-- fn_create_payment: amount read from plans, frozen on the order (INV-05) ----------------------
insert into orders select 'w1', order_id from public.fn_create_payment(pg_temp.phone(1), 'weekly', null);
select results_eq(
  $$ select status::text, amount_xaf, plan::text, provider from public.payments
     where order_id = (select id from orders where name = 'w1') $$,
  $$ values ('pending', 600, 'weekly', 'moneyfusion') $$,
  'fn_create_payment creates a pending order with the amount of the plan'
);
select throws_ok($$ select * from public.fn_create_payment(pg_temp.phone(1), 'weekly', null, 'unknown_provider') $$,
  'P0001', 'unknown_provider', 'only known providers');
select is(
  (select ref_code from public.payments p join public.fn_create_payment(pg_temp.phone(2), 'monthly', 'NOPE') f
     on f.order_id = p.order_id),
  null, 'an unknown referral code is ignored silently (§8.1)');

select lives_ok($$ select public.fn_attach_provider_ref((select id from orders where name = 'w1'), 'tok_w1') $$,
  'the provider reference is attached once the provider created the payment');
select throws_ok($$ select public.fn_attach_provider_ref((select id from orders where name = 'w1'), 'tok_other') $$,
  'P0001', 'provider_ref_already_set', 'and cannot be replaced');

-- T-01 (activation): ten deliveries, one activation ---------------------------------------------
select is(public.fn_confirm_payment((select id from orders where name = 'w1'), 'tok_w1', 600), 'confirmed',
  'T-01: the first confirmation activates');
select is(
  (select array_agg(r) from (select public.fn_confirm_payment((select id from orders where name = 'w1'), 'tok_w1', 600) r
                             from generate_series(1, 9)) x),
  array_fill('already_processed'::text, array[9]),
  'T-01: the nine replays are already_processed (INV-04)');
select is((select count(*)::int from public.subscriptions where phone_hash = pg_temp.phone(1)), 1,
  'T-01: exactly one subscription row');
select ok(
  (select expires_at between now() + interval '7 days' - interval '1 second' and now() + interval '7 days'
   from public.subscriptions where phone_hash = pg_temp.phone(1)),
  'T-01: activated for exactly 7 days, not 70');
select results_eq(
  $$ select status::text, provider_ref, confirmed_at is not null from public.payments
     where order_id = (select id from orders where name = 'w1') $$,
  $$ values ('confirmed', 'tok_w1', true) $$,
  'the payment is confirmed with its reference and time');

-- T-02: different amount ------------------------------------------------------------------------
insert into orders select 'm3', order_id from public.fn_create_payment(pg_temp.phone(3), 'monthly', null);
select is(public.fn_confirm_payment((select id from orders where name = 'm3'), 'tok_m3', 1999), 'amount_mismatch',
  'T-02: a different amount returns amount_mismatch (INV-05)');
select is((select status::text from public.payments where order_id = (select id from orders where name = 'm3')),
  'pending', 'T-02: the payment stays pending');
select is((select count(*)::int from public.subscriptions where phone_hash = pg_temp.phone(3)), 0,
  'T-02: no subscription is created');
select results_eq(
  $$ select kind, (details ->> 'expected')::int, (details ->> 'received')::int from public.payment_anomalies
     where order_id = (select id from orders where name = 'm3') $$,
  $$ values ('amount_mismatch', 2000, 1999) $$,
  'T-02: the anomaly is logged with expected and received amounts');

-- Reference mismatch: the provider reference must match the one stored at creation -------------
insert into orders select 'r4', order_id from public.fn_create_payment(pg_temp.phone(4), 'weekly', null);
select public.fn_attach_provider_ref((select id from orders where name = 'r4'), 'tok_r4');
select is(public.fn_confirm_payment((select id from orders where name = 'r4'), 'tok_forged', 600), 'reference_mismatch',
  'a confirmation for another provider reference is refused');
select is((select status::text from public.payments where order_id = (select id from orders where name = 'r4')),
  'pending', 'and the payment stays pending');

select is(public.fn_confirm_payment('00000000-0000-4000-8000-0000000000ff', 'tok_x', 600), 'unknown_order',
  'an unknown order activates nothing');

-- T-09: duration accumulates before expiry, restarts from now after expiry ----------------------
insert into public.subscriptions (phone_hash, expires_at) values (pg_temp.phone(5), now() + interval '3 days');
insert into orders select 'p5', order_id from public.fn_create_payment(pg_temp.phone(5), 'weekly', null);
select public.fn_confirm_payment((select id from orders where name = 'p5'), 'tok_p5', 600);
select is((select expires_at from public.subscriptions where phone_hash = pg_temp.phone(5)),
  now() + interval '10 days', 'T-09: paying 3 days before expiry gives 3 + 7 = 10 days');

insert into public.subscriptions (phone_hash, expires_at) values (pg_temp.phone(6), now() - interval '20 days');
insert into orders select 'p6', order_id from public.fn_create_payment(pg_temp.phone(6), 'monthly', null);
select public.fn_confirm_payment((select id from orders where name = 'p6'), 'tok_p6', 2000);
select is((select expires_at from public.subscriptions where phone_hash = pg_temp.phone(6)),
  now() + interval '30 days', 'T-09: paying after expiry starts again from now (30 days)');

-- §7.1: pending -> failed, pending -> expired, expired -> confirmed (late) ----------------------
insert into orders select 'f7', order_id from public.fn_create_payment(pg_temp.phone(7), 'weekly', null);
select is(public.fn_fail_payment((select id from orders where name = 'f7'), 'tok_f7'), 'failed',
  'the provider can report a failure');
select is(public.fn_confirm_payment((select id from orders where name = 'f7'), 'tok_f7', 600), 'invalid_state',
  'a failed payment is never activated afterwards');

insert into orders select 'e8', order_id from public.fn_create_payment(pg_temp.phone(8), 'weekly', null);
insert into orders select 'e9', order_id from public.fn_create_payment(pg_temp.phone(9), 'weekly', null);
update public.payments set created_at = now() - interval '31 minutes'
 where order_id in (select id from orders where name in ('e8', 'e9'));
select is(public.fn_expire_pending_payments(), 2, 'expire-pending-payments expires orders older than the TTL');
select is((select count(*)::int from public.payments where status = 'expired'), 2, 'both are expired');
select is(public.fn_expire_pending_payments(), 0, 'the job is idempotent');

select is(public.fn_confirm_payment((select id from orders where name = 'e8'), 'tok_e8', 600), 'confirmed',
  'a late confirmation of an expired payment activates (the money was received)');
select is((select kind from public.payment_anomalies where order_id = (select id from orders where name = 'e8')),
  'late_confirmation', 'and is logged as late_confirmation');

-- Q-02: expired + different amount -> stays expired, anomaly
select is(public.fn_confirm_payment((select id from orders where name = 'e9'), 'tok_e9', 500), 'amount_mismatch',
  'Q-02: a late confirmation with a different amount is refused');
select is((select status::text from public.payments where order_id = (select id from orders where name = 'e9')),
  'expired', 'Q-02: the payment stays expired');

-- Status read for the BFF ------------------------------------------------------------------------
select is(public.fn_payment_status((select id from orders where name = 'w1')), 'confirmed',
  'fn_payment_status returns the status');
select is(public.fn_payment_status('00000000-0000-4000-8000-0000000000ff'), null,
  'and null for an unknown order');

-- INV-01 structural: only fn_confirm_payment and admin_* functions write subscriptions ----------
select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prosrc ~* '(insert\s+into|update)\s+public\.subscriptions'
       and p.proname <> 'fn_confirm_payment'
       and p.proname not like 'admin\_%' escape '\' $$,
  'INV-01: no other function writes subscriptions'
);

-- Without a referral code, a confirmation creates no commission (M5 rules: 10_referrals)
select is((select count(*)::int from public.commissions), 0, 'no referral code, no commission');

select * from finish();
rollback;
