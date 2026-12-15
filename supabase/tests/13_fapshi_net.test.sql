-- Provider change (2026-12-15): Fapshi direct pay, 3 % fee.
-- INV-05 still compares the amount paid with the plan price; the net received is stored and the
-- creator percentages apply to it (decision 2026-12-15). Ambassador flat amounts do not change.
begin;
create extension if not exists pgtap with schema extensions;

select plan(13);

create function pg_temp.phone(p_n int) returns bytea language sql as $$
  select decode(lpad(to_hex(p_n), 64, '0'), 'hex')
$$;
create function pg_temp.order_for(p_n int, p_plan plan_code, p_code text) returns uuid language sql as $$
  select order_id from public.fn_create_payment(pg_temp.phone(p_n), p_plan, p_code)
$$;
create temp table orders (name text primary key, id uuid not null);

insert into public.referral_codes (code, owner_name, kind, owner_phone_hash, first_pct, renewal_pct, cap_weeks) values
  ('NETC', 'Creator net', 'creator', null, 25, 10, 6);
insert into public.referral_codes (code, owner_name, kind, owner_phone_hash,
  first_flat_weekly_xaf, first_flat_monthly_xaf, renewal_flat_weekly_xaf, cap_weeks) values
  ('NETA', 'Ambassador net', 'ambassador', pg_temp.phone(900), 150, 600, 100, 8);

-- Provider ---------------------------------------------------------------------------------------
insert into orders values ('a', pg_temp.order_for(1, 'weekly', 'NETC'));
select is((select provider from public.payments where order_id = (select id from orders where name = 'a')),
  'fapshi', 'new orders are created for Fapshi');
select throws_ok($$ select * from public.fn_create_payment(pg_temp.phone(1), 'weekly', null, 'moneyfusion') $$,
  'P0001', 'unknown_provider', 'MoneyFusion is no longer accepted for new orders');
select lives_ok($$ select * from public.fn_create_payment(pg_temp.phone(1), 'weekly', null, 'mock') $$,
  'the mock provider stays available for CI');

-- Net amount and creator commission on the net ---------------------------------------------------
select is(public.fn_payment_provider_ref((select id from orders where name = 'a')), null,
  'no transaction id before direct pay');
select public.fn_attach_provider_ref((select id from orders where name = 'a'), 'tx_a');
select is(public.fn_payment_provider_ref((select id from orders where name = 'a')), 'tx_a',
  'fn_payment_provider_ref returns the Fapshi transaction id');

select is(public.fn_confirm_payment((select id from orders where name = 'a'), 'tx_a', 600, 582), 'confirmed',
  'a Fapshi payment of 600 with 582 received is confirmed');
select is((select net_amount_xaf from public.payments where order_id = (select id from orders where name = 'a')),
  582, 'the net received is stored on the order');
select is((select amount_xaf from public.commissions where payment_order_id = (select id from orders where name = 'a')),
  145, 'creator 25 % applies to the net: floor(582 x 25 %) = 145');

-- Ambassador: flat amounts, unchanged by the fee ---------------------------------------------------
insert into orders values ('b', pg_temp.order_for(2, 'weekly', 'NETA'));
select public.fn_confirm_payment((select id from orders where name = 'b'), 'tx_b', 600, 582);
select is((select amount_xaf from public.commissions where payment_order_id = (select id from orders where name = 'b')),
  150, 'ambassador first weekly payment stays 150 (flat amount)');

-- INV-05 with the net ----------------------------------------------------------------------------
insert into orders values ('c', pg_temp.order_for(3, 'weekly', null));
select is(public.fn_confirm_payment((select id from orders where name = 'c'), 'tx_c', 600, 601), 'amount_mismatch',
  'a net above the amount paid is an anomaly');
select is(public.fn_confirm_payment((select id from orders where name = 'c'), 'tx_c', 600, -1), 'amount_mismatch',
  'a negative net is an anomaly');
select is((select status::text from public.payments where order_id = (select id from orders where name = 'c')),
  'pending', 'and the order stays pending');

-- Without a net (SQL callers of M3), the net is the amount ----------------------------------------
insert into orders values ('d', pg_temp.order_for(4, 'monthly', null));
select public.fn_confirm_payment((select id from orders where name = 'd'), 'tx_d', 2000);
select is((select net_amount_xaf from public.payments where order_id = (select id from orders where name = 'd')),
  2000, 'without a net, the net equals the amount');

select * from finish();
rollback;
