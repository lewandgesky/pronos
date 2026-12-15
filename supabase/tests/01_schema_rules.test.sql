-- Schema-level rules that already hold at M0: money columns are integers (INV-10), the audit log is
-- append-only (INV-07, part of T-11), seeded parameters exist, key constraints reject bad data.
begin;
create extension if not exists pgtap with schema extensions;

select plan(12);

-- INV-10: every *_xaf column in public is an integer type, never numeric/float.
select is_empty(
  $$ select table_name || '.' || column_name from information_schema.columns
     where table_schema = 'public' and column_name like '%\_xaf' escape '\'
       and data_type not in ('integer', 'bigint', 'smallint') $$,
  'every *_xaf column is an integer (INV-10)'
);

select results_eq(
  $$ select code::text, price_xaf, duration_days, plan_weeks from public.plans order by plans.code $$,
  $$ values ('weekly', 600, 7, 1), ('monthly', 2000, 30, 4) $$,
  'plans are seeded with §6.1 values'
);

select is(public.fn_setting_int('grace_hours'), 12, 'grace_hours defaults to 12 (O-04)');
select is(public.fn_setting_int('max_devices'), 2, 'max_devices defaults to 2');
select is(public.fn_setting_int('content_version'), 0, 'content_version starts at 0');

-- INV-07: admin_audit_log rejects UPDATE, DELETE and TRUNCATE.
insert into public.admin_audit_log (admin_id, action, entity)
values ('00000000-0000-4000-8000-000000000001', 'test', 'test');

select throws_ok('update public.admin_audit_log set action = ''x''', '42501', null,
  'audit log refuses UPDATE (INV-07)');
select throws_ok('delete from public.admin_audit_log', '42501', null,
  'audit log refuses DELETE (INV-07)');
select throws_ok('truncate public.admin_audit_log', '42501', null,
  'audit log refuses TRUNCATE (INV-07)');

-- Identity hashes are exactly 32 bytes (HMAC-SHA256, ADR-04): a raw phone number cannot fit.
select throws_ok(
  $$ insert into public.subscriptions (phone_hash, expires_at)
     values (convert_to('+237600000000', 'UTF8'), now()) $$,
  '23514', null, 'a plaintext phone number is rejected as phone_hash (INV-03)'
);

-- INV-12: one referrer per number for life.
insert into public.referral_codes (code, owner_name, kind, first_pct, renewal_pct, cap_weeks)
values ('CREATOR1', 'Test creator', 'creator', 25, 10, 6);
insert into public.referrals (referred_phone_hash, referrer_code)
values (decode(repeat('cd', 32), 'hex'), 'CREATOR1');
select throws_ok(
  $$ insert into public.referrals (referred_phone_hash, referrer_code)
     values (decode(repeat('cd', 32), 'hex'), 'CREATOR1') $$,
  '23505', null, 'a number cannot get a second referrer (INV-12)'
);

-- rate_limit_hit: atomic fixed window.
select ok(public.rate_limit_hit('t:ip:1', 2, interval '1 minute'), 'first hit allowed');
select ok(public.rate_limit_hit('t:ip:1', 2, interval '1 minute')
          and not public.rate_limit_hit('t:ip:1', 2, interval '1 minute'),
          'second hit allowed, third refused');

select * from finish();
rollback;
