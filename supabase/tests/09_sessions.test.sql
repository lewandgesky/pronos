-- M4: device sessions (§7.6), access check (INV-15), session claim, account recovery (O-05).
-- T-06: the third active session revokes the oldest one (INV-13).
begin;
create extension if not exists pgtap with schema extensions;

select plan(30);

create function pg_temp.phone(p_n int) returns bytea language sql as $$
  select decode(lpad(to_hex(p_n), 64, '0'), 'hex')
$$;
create temp table s (name text primary key, id uuid not null);

-- A subscriber with an active subscription
insert into public.subscriptions (phone_hash, expires_at) values (pg_temp.phone(1), now() + interval '7 days');

-- T-06 --------------------------------------------------------------------------------------------
insert into s values ('a', public.fn_create_session(pg_temp.phone(1), 'Phone A'));
update public.device_sessions set created_at = now() - interval '2 hours' where id = (select id from s where name = 'a');
insert into s values ('b', public.fn_create_session(pg_temp.phone(1), 'Phone B'));
update public.device_sessions set created_at = now() - interval '1 hour' where id = (select id from s where name = 'b');
select is((select count(*)::int from public.device_sessions where phone_hash = pg_temp.phone(1) and revoked_at is null),
  2, 'two active sessions are allowed (max_devices = 2)');

insert into s values ('c', public.fn_create_session(pg_temp.phone(1), 'Phone C'));
select is((select count(*)::int from public.device_sessions where phone_hash = pg_temp.phone(1) and revoked_at is null),
  2, 'T-06: still two active sessions after a third login');
select ok((select revoked_at is not null from public.device_sessions where id = (select id from s where name = 'a')),
  'T-06: the oldest session is revoked');
select ok((select revoked_at is null from public.device_sessions where id = (select id from s where name = 'b')),
  'T-06: the second session is kept');

select throws_ok($$ select public.fn_create_session(pg_temp.phone(99), 'x') $$, 'P0001', 'no_subscription',
  'no session without a subscription');

-- INV-15: access is checked in the database on every protected read --------------------------------
select is((select status from public.fn_session_access((select id from s where name = 'b'))), 'ok',
  'an active session of an active subscriber has access');
select is((select status from public.fn_session_access((select id from s where name = 'a'))), 'revoked',
  'a revoked session has no access');
select is((select status from public.fn_session_access('00000000-0000-4000-8000-0000000000ff')), 'unknown',
  'an unknown session has no access');
select ok((select expires_at is not null from public.fn_session_access((select id from s where name = 'b'))),
  'the access check returns the expiry date');

-- last_seen_at is refreshed at most once every 10 minutes
update public.device_sessions set last_seen_at = now() - interval '11 minutes' where id = (select id from s where name = 'b');
select public.fn_session_access((select id from s where name = 'b'));
select ok((select last_seen_at > now() - interval '1 second' from public.device_sessions where id = (select id from s where name = 'b')),
  'last_seen_at is refreshed after 10 minutes');
update public.device_sessions set last_seen_at = now() - interval '5 minutes' where id = (select id from s where name = 'b');
select public.fn_session_access((select id from s where name = 'b'));
select ok((select last_seen_at < now() - interval '4 minutes' from public.device_sessions where id = (select id from s where name = 'b')),
  'but not more than once every 10 minutes');

-- Grace period (§7.3, O-04: 12 h) and expiry
insert into public.subscriptions (phone_hash, expires_at) values (pg_temp.phone(2), now() - interval '11 hours');
insert into s values ('g', public.fn_create_session(pg_temp.phone(2), 'Grace'));
select is((select status from public.fn_session_access((select id from s where name = 'g'))), 'ok',
  'access is kept during the 12 h grace period');
update public.subscriptions set expires_at = now() - interval '13 hours' where phone_hash = pg_temp.phone(2);
select is((select status from public.fn_session_access((select id from s where name = 'g'))), 'expired',
  'T-04: expired beyond the grace period');

-- Ban cuts access at once
update public.subscriptions set banned_at = now() where phone_hash = pg_temp.phone(1);
select is((select status from public.fn_session_access((select id from s where name = 'b'))), 'banned',
  'T-04: a banned subscriber loses access immediately');
select throws_ok($$ select public.fn_create_session(pg_temp.phone(1), 'x') $$, 'P0001', 'banned',
  'a banned subscriber cannot open a session');
update public.subscriptions set banned_at = null where phone_hash = pg_temp.phone(1);

-- Devices: list and revoke own devices only --------------------------------------------------------
select is((select count(*)::int from public.fn_list_devices((select id from s where name = 'b'))), 2,
  'fn_list_devices lists the active devices of the same subscriber');
select ok((select bool_or(is_current) from public.fn_list_devices((select id from s where name = 'b'))),
  'and marks the current one');
select is(public.fn_revoke_device((select id from s where name = 'b'), (select id from s where name = 'g')), false,
  'a subscriber cannot revoke the device of another subscriber');
select is(public.fn_revoke_device((select id from s where name = 'b'), (select id from s where name = 'c')), true,
  'a subscriber revokes one of their own devices');
select is((select status from public.fn_session_access((select id from s where name = 'c'))), 'revoked',
  'and that device loses access at once');

-- Session claim after payment (§7.6): once per order ---------------------------------------------
create temp table o (id uuid);
insert into o select order_id from public.fn_create_payment(pg_temp.phone(3), 'weekly', null);
select is((select result from public.fn_claim_payment_session((select id from o), 'New phone')), 'not_confirmed',
  'no session for an order that is not confirmed');
select public.fn_confirm_payment((select id from o), 'tok_3', 600);
create temp table claim as select * from public.fn_claim_payment_session((select id from o), 'New phone');
select is((select result from claim), 'created', 'the first claim of a confirmed order creates a session');
select is((select status from public.fn_session_access((select session_id from claim))), 'ok',
  'and that session has access');
select is((select result from public.fn_claim_payment_session((select id from o), 'Other phone')), 'already_claimed',
  'a second claim creates nothing: recovery is required (§7.6)');
select ok((select claimed_at is not null from public.payments where order_id = (select id from o)),
  'claimed_at is set');

-- Account recovery (O-05): code stored hashed, 10 min, 5 attempts ----------------------------------
create temp table ch (name text primary key, id uuid);
insert into ch values ('first', public.fn_recovery_start(pg_temp.phone(3), decode(repeat('aa', 32), 'hex')));
select is((select result from public.fn_recovery_verify((select id from ch where name = 'first'), decode(repeat('bb', 32), 'hex'), 'Lost phone')),
  'invalid', 'a wrong code is refused');
select is((select result from public.fn_recovery_verify((select id from ch where name = 'first'), decode(repeat('aa', 32), 'hex'), 'Lost phone')),
  'created', 'the right code opens a session');
select is((select result from public.fn_recovery_verify((select id from ch where name = 'first'), decode(repeat('aa', 32), 'hex'), 'Again')),
  'invalid', 'a challenge is single-use');

insert into ch values ('second', public.fn_recovery_start(pg_temp.phone(3), decode(repeat('cc', 32), 'hex')));
select is(
  (select array_agg(r) from (
     select (public.fn_recovery_verify((select id from ch where name = 'second'), decode(repeat('00', 32), 'hex'), 'x')).result r
     from generate_series(1, 5)) t),
  array['invalid', 'invalid', 'invalid', 'invalid', 'invalid'], 'five wrong attempts');
select is((select result from public.fn_recovery_verify((select id from ch where name = 'second'), decode(repeat('cc', 32), 'hex'), 'x')),
  'invalid', 'after five attempts even the right code is refused');

select * from finish();
rollback;
