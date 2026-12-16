-- M8 (§7.7, §13): reconcile-payments candidates, cleanup retention (Q-51), health metrics.
begin;
create extension if not exists pgtap with schema extensions;

select plan(15);

create function pg_temp.phone(p_n int) returns bytea language sql as $$
  select decode(lpad(to_hex(p_n), 64, '0'), 'hex')
$$;
create temp table orders (name text primary key, id uuid not null);
create function pg_temp.order_at(p_name text, p_ago interval, p_ref text) returns void language plpgsql as $$
declare v_id uuid;
begin
  select order_id into v_id from public.fn_create_payment(pg_temp.phone(700), 'weekly', null, 'fapshi');
  if p_ref is not null then perform public.fn_attach_provider_ref(v_id, p_ref); end if;
  update public.payments set created_at = now() - p_ago where order_id = v_id;
  insert into orders values (p_name, v_id);
end $$;

-- Start from a clean slate for the counters (rolled back at the end).
delete from public.payment_anomalies;
delete from public.webhook_events;
update public.payments set status = 'failed' where status in ('pending', 'expired');
update public.payments set created_at = now() - interval '30 days';

-- reconcile-payments candidates ------------------------------------------------------------------
select pg_temp.order_at('fresh', interval '2 minutes', 'tx_fresh');     -- too recent: the page polls
select pg_temp.order_at('stuck', interval '40 minutes', 'tx_stuck');    -- pending with a transaction
select pg_temp.order_at('noref', interval '40 minutes', null);          -- Fapshi never accepted it
select pg_temp.order_at('late', interval '2 days', 'tx_late');          -- expired, maybe paid late
update public.payments set status = 'expired' where order_id = (select id from orders where name = 'late');
select pg_temp.order_at('old', interval '9 days', 'tx_old');            -- beyond the 7-day window
update public.payments set status = 'expired' where order_id = (select id from orders where name = 'old');
select pg_temp.order_at('done', interval '1 hour', 'tx_done');
select public.fn_confirm_payment((select id from orders where name = 'done'), 'tx_done', 600, 582);

select results_eq(
  $$ select provider_ref from public.fn_reconcile_candidates(50) order by provider_ref $$,
  $$ values ('tx_late'::text), ('tx_stuck') $$,
  'reconcile: pending or expired orders with a transaction, 10 minutes to 7 days old');
select is((select count(*)::int from public.fn_reconcile_candidates(1)), 1,
  'reconcile: the batch size is respected');
select results_eq(
  $$ select k from jsonb_object_keys(to_jsonb((select r from public.fn_reconcile_candidates(1) r))) k order by k $$,
  $$ values ('order_id'::text), ('provider_ref') $$,
  'INV-03: candidates expose no phone hash');
select is(public.fn_confirm_payment((select id from orders where name = 'late'), 'tx_late', 600, 582),
  'confirmed', 'a late approval found by reconcile still activates the order');

-- Health metrics ---------------------------------------------------------------------------------
update public.payments set created_at = now() - interval '2 hours'
 where order_id = (select id from orders where name = 'stuck');
insert into public.webhook_events (provider, dedupe_key, payload, received_at, processed_at, error) values
  ('fapshi', 'tx_e:FAILED', '{}', now() - interval '1 hour', now() - interval '1 hour', 'provider_unreachable'),
  ('fapshi', 'tx_u:SUCCESSFUL', '{}', now() - interval '20 minutes', null, null),
  ('fapshi', 'tx_ok:SUCCESSFUL', '{}', now() - interval '5 minutes', now() - interval '5 minutes', null);
insert into public.payment_anomalies (order_id, kind) values
  ((select id from orders where name = 'stuck'), 'amount_mismatch');

select is((public.fn_ops_health() ->> 'pendingStale')::int, 1,
  'health: a pending order older than the TTL + 30 min is stale (expire job stuck)');
select is((public.fn_ops_health() ->> 'pendingWithoutRef')::int, 1,
  'health: a pending order without a Fapshi transaction after 10 min (Fapshi unreachable)');
select is((public.fn_ops_health() ->> 'webhookErrors24h')::int, 1, 'health: webhook errors of the last 24 h');
select is((public.fn_ops_health() ->> 'webhookUnprocessed')::int, 1,
  'health: webhook events received but not processed for 10 min');
select is((public.fn_ops_health() ->> 'anomalies24h')::int, 2,
  'health: payment anomalies of the last 24 h (the late confirmation above + one mismatch)');
select is((public.fn_ops_health() ->> 'confirmed24h')::int, 1, 'health: confirmed payments of the last 24 h');
select is(public.fn_ops_health() ?| array['phone', 'phone_hash', 'phoneHash'], false,
  'INV-03: the health metrics carry no phone data');

-- cleanup (Q-51) ---------------------------------------------------------------------------------
insert into public.subscriptions (phone_hash, expires_at) values (pg_temp.phone(800), now() + interval '7 days');
insert into public.device_sessions (phone_hash, revoked_at) values
  (pg_temp.phone(800), now() - interval '31 days'),
  (pg_temp.phone(800), now() - interval '29 days'),
  (pg_temp.phone(800), null);
insert into public.webhook_events (provider, dedupe_key, payload, received_at, processed_at) values
  ('fapshi', 'tx_old1:SUCCESSFUL', '{}', now() - interval '100 days', now() - interval '91 days'),
  ('fapshi', 'tx_old2:SUCCESSFUL', '{}', now() - interval '89 days', now() - interval '89 days');
insert into public.rate_limits (key, window_start, hits) values
  ('test:old', now() - interval '2 days', 1), ('test:new', now(), 1);

select is(public.fn_cleanup(),
  jsonb_build_object('sessions', 1, 'webhookEvents', 1, 'rateLimits', 1, 'recoveryChallenges', 0),
  'cleanup purges sessions revoked > 30 days, processed events > 90 days, old rate-limit windows');
select is((select count(*)::int from public.device_sessions where phone_hash = pg_temp.phone(800)), 2,
  'cleanup keeps active sessions and recently revoked ones');
select isnt_empty($$ select 1 from public.payments where order_id = (select id from orders where name = 'old') $$,
  'cleanup never deletes a payment');

-- Privileges -------------------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.fn_ops_health()', 'EXECUTE')
          and not has_function_privilege('authenticated', 'public.fn_cleanup()', 'EXECUTE')
          and not has_function_privilege('anon', 'public.fn_reconcile_candidates(integer)', 'EXECUTE'),
  'INV-08: the ops functions are server-only');

select * from finish();
rollback;
