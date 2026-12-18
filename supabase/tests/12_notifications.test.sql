-- M7: Web Push subscriptions, notifications with an audience, expiry reminders J-2 / J-0 (17:00
-- Africa/Douala), new tip notification on publication, invalid endpoints purged, roles (T-12).
begin;
create extension if not exists pgtap with schema extensions;

select plan(36);

create function pg_temp.phone(p_n int) returns bytea language sql as $$
  select decode(lpad(to_hex(p_n), 64, '0'), 'hex')
$$;
-- A subscriber expiring at p_expires, with one session and one push endpoint "https://fcm.googleapis.com/fcm/send/e<n>".
create function pg_temp.subscriber(p_n int, p_expires timestamptz, p_locale text default 'fr') returns uuid
language plpgsql as $$
declare v_session uuid;
begin
  insert into public.subscriptions (phone_hash, expires_at) values (pg_temp.phone(p_n), p_expires);
  v_session := public.fn_create_session(pg_temp.phone(p_n), 'test');
  perform public.fn_push_subscribe(v_session, 'https://fcm.googleapis.com/fcm/send/e' || p_n,
                                   'BPUBKEY' || p_n, 'AUTH' || p_n, 'android', p_locale);
  return v_session;
end $$;
create function pg_temp.targets(p_notification uuid, p_now timestamptz default now()) returns text[]
language sql as $$
  select coalesce(array_agg(endpoint order by endpoint), '{}')
  from public.fn_notification_targets(p_notification, p_now)
$$;
create function pg_temp.e(variadic p_n int[]) returns text[] language sql as $$
  select array_agg('https://fcm.googleapis.com/fcm/send/e' || n order by 'https://fcm.googleapis.com/fcm/send/e' || n)
  from unnest(p_n) n
$$;
create temp table ids (name text primary key, id uuid not null);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000001', 'super@test.local'),
  ('00000000-0000-4000-a000-000000000002', 'editor@test.local'),
  ('00000000-0000-4000-a000-000000000003', 'support@test.local');
insert into public.admin_users (user_id, role) values
  ('00000000-0000-4000-a000-000000000001', 'super_admin'),
  ('00000000-0000-4000-a000-000000000002', 'editor'),
  ('00000000-0000-4000-a000-000000000003', 'support');

-- Subscribers: 1 VIP for 20 days, 2 expiring in 30 h, 3 expired 10 days ago (no VIP access).
insert into ids values ('s1', pg_temp.subscriber(1, now() + interval '20 days'));
insert into ids values ('s2', pg_temp.subscriber(2, now() + interval '30 hours', 'en'));
insert into ids values ('s3', pg_temp.subscriber(3, now() - interval '10 days'));

-- Subscription to push ------------------------------------------------------------------------
select is((select count(*)::int from public.push_subscriptions), 3, 'a session can register a push endpoint');
select results_eq(
  $$ select keys ->> 'p256dh', keys ->> 'auth', platform, locale from public.push_subscriptions
     where endpoint = 'https://fcm.googleapis.com/fcm/send/e2' $$,
  $$ values ('BPUBKEY2', 'AUTH2', 'android', 'en') $$,
  'keys, platform and locale are stored with the endpoint');
select is(public.fn_push_subscribe((select id from ids where name = 's1'), 'https://fcm.googleapis.com/fcm/send/e1',
                                   'BNEW', 'ANEW', 'android', 'fr'), true,
  'registering the same endpoint again updates it');
select is((select count(*)::int from public.push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/e1'), 1,
  'one row per endpoint');
update public.device_sessions set revoked_at = now() where id = (select id from ids where name = 's3');
select is(public.fn_push_subscribe((select id from ids where name = 's3'), 'https://fcm.googleapis.com/fcm/send/x',
                                   'K', 'A', 'android', 'fr'), false,
  'a revoked session cannot register an endpoint');
select is(public.fn_push_subscribe('00000000-0000-4000-8000-0000000000ff', 'https://fcm.googleapis.com/fcm/send/y',
                                   'K', 'A', 'android', 'fr'), false,
  'an unknown session cannot register an endpoint');
select throws_ok($$ select public.fn_push_subscribe((select id from ids where name = 's1'), 'http://fcm.googleapis.com/x',
                                   'K', 'A', 'android', 'fr') $$,
  'P0001', 'invalid_endpoint', 'only https endpoints are accepted');

-- Audience: only the chosen people receive the notification ---------------------------------
insert into ids values ('all', public.admin_create_notification('00000000-0000-4000-a000-000000000002', 'aal2', null,
  '{"fr":"Info","en":"News"}', '{"fr":"Bonjour","en":"Hello"}', 'all', null, '/'));
insert into ids values ('vip', public.admin_create_notification('00000000-0000-4000-a000-000000000002', 'aal2', null,
  '{"fr":"VIP","en":"VIP"}', '{"fr":"Pour les VIP","en":"For VIP"}', 'vip', null, '/vip'));
insert into ids values ('free', public.admin_create_notification('00000000-0000-4000-a000-000000000001', 'aal2', null,
  '{"fr":"Offre","en":"Offer"}', '{"fr":"Revenez","en":"Come back"}', 'free', null, '/package'));
insert into ids values ('exp', public.admin_create_notification('00000000-0000-4000-a000-000000000001', 'aal2', null,
  '{"fr":"Bientôt","en":"Soon"}', '{"fr":"Renouvelez","en":"Renew"}', 'expiring', null, '/package'));

select is(pg_temp.targets((select id from ids where name = 'all')), pg_temp.e(1, 2, 3), 'audience all: every endpoint');
select is(pg_temp.targets((select id from ids where name = 'vip')), pg_temp.e(1, 2), 'audience vip: active subscribers only');
select is(pg_temp.targets((select id from ids where name = 'free')), pg_temp.e(3), 'audience free: no active subscription');
select is(pg_temp.targets((select id from ids where name = 'exp')), pg_temp.e(2), 'audience expiring: active, expiring within 48 h');
select is((select locale from public.fn_notification_targets((select id from ids where name = 'all'), now())
           where endpoint like '%e2'), 'en', 'each target carries its language');

-- Admin rules (§8.3: super_admin, editor; T-12: support cannot send) --------------------------
select throws_ok($$ select public.admin_create_notification('00000000-0000-4000-a000-000000000003', 'aal2', null,
  '{"fr":"x","en":"x"}', '{"fr":"x","en":"x"}', 'all', null, '/') $$,
  '42501', 'forbidden', 'T-12: support cannot send a notification');
select throws_ok($$ select public.admin_create_notification('00000000-0000-4000-a000-000000000002', 'aal1', null,
  '{"fr":"x","en":"x"}', '{"fr":"x","en":"x"}', 'all', null, '/') $$,
  '42501', 'mfa_required', 'MFA is required');
select throws_ok($$ select public.admin_create_notification('00000000-0000-4000-a000-000000000002', 'aal2', null,
  '{"fr":"x"}', '{"fr":"x","en":"x"}', 'all', null, '/') $$,
  'P0001', 'invalid_text', 'title and body need French and English');
select throws_ok($$ select public.admin_create_notification('00000000-0000-4000-a000-000000000002', 'aal2', null,
  '{"fr":"x","en":"x"}', '{"fr":"x","en":"x"}', 'expiring_d0', null, '/') $$,
  'P0001', 'invalid_audience', 'reminder audiences are reserved to the scheduled job');
select throws_ok($$ select public.admin_create_notification('00000000-0000-4000-a000-000000000002', 'aal2', null,
  '{"fr":"x","en":"x"}', '{"fr":"x","en":"x"}', 'all', null, 'https://evil.example') $$,
  'P0001', 'invalid_url', 'the link stays inside the app');
select throws_ok($$ select public.admin_create_notification('00000000-0000-4000-a000-000000000002', 'aal2', null,
  '{"fr":"x","en":"x"}', '{"fr":"x","en":"x"}', 'all', now() - interval '1 hour', '/') $$,
  'P0001', 'scheduled_in_past', 'a programmed send is in the future');
select is((select count(*)::int from public.admin_audit_log where action = 'notification.create'), 4,
  'every send is audited');

-- Dispatch: due notifications are claimed once; scheduled ones wait ---------------------------
insert into ids values ('later', public.admin_create_notification('00000000-0000-4000-a000-000000000002', 'aal2', null,
  '{"fr":"Plus tard","en":"Later"}', '{"fr":"x","en":"x"}', 'all', now() + interval '1 hour', '/'));
select is((select array_agg(id order by id) from public.fn_push_claim_due(10)),
  (select array_agg(id order by id) from ids where name in ('all', 'vip', 'free', 'exp')),
  'due notifications are claimed, the programmed one waits');
select is((select count(*)::int from public.fn_push_claim_due(10)), 0, 'a notification is claimed only once');

-- Invalid endpoints (404/410) are purged ---------------------------------------------------------
select is(public.fn_push_purge(array[(select id from public.push_subscriptions where endpoint like '%e3')]), 1,
  'an endpoint answered 404 or 410 is deleted');
select is(pg_temp.targets((select id from ids where name = 'all')), pg_temp.e(1, 2), 'and no longer receives anything');
select public.fn_push_record_delivery((select id from ids where name = 'all'), 2, 1, 1);
select results_eq(
  $$ select delivery from public.notifications where id = (select id from ids where name = 'all') $$,
  $$ values ('{"sent": 2, "failed": 1, "purged": 1}'::jsonb) $$,
  'the send log keeps counts only, never a phone number');

-- Expiry reminders J-2 and J-0 at 17:00 Africa/Douala ------------------------------------------
-- Douala is UTC+1: 17:00 Douala = 16:00 UTC. Fixed clock: 2026-12-10 16:00 UTC.
insert into ids values ('d2', pg_temp.subscriber(4, '2026-12-12 20:00+01'));   -- expires in 2 Douala days
insert into ids values ('d0', pg_temp.subscriber(5, '2026-12-10 23:30+01'));   -- expires this Douala day
insert into ids values ('d1', pg_temp.subscriber(6, '2026-12-11 10:00+01'));   -- tomorrow: no reminder
insert into ids values ('late', pg_temp.subscriber(7, '2026-12-11 00:30+01')); -- 23:30 UTC on the 10th, but the 11th in Douala

select is(public.fn_queue_expiry_reminders('2026-12-10 16:00+00'), 2, 'expiry-reminders queues a J-2 and a J-0 notification');
select is(public.fn_queue_expiry_reminders('2026-12-10 16:05+00'), 0, 'and only once per Douala day');
select is(pg_temp.targets((select id from public.notifications where audience = 'expiring_d2'), '2026-12-10 16:00+00'),
  pg_temp.e(4), 'J-2 reaches the subscribers whose access ends in two days (Douala dates)');
select is(pg_temp.targets((select id from public.notifications where audience = 'expiring_d0'), '2026-12-10 16:00+00'),
  pg_temp.e(5), 'J-0 reaches the subscribers whose access ends today, not tomorrow (Douala dates)');
select results_eq(
  $$ select kind, created_by is null, title ->> 'fr' is not null from public.notifications where audience = 'expiring_d0' $$,
  $$ values ('expiry_reminder', true, true) $$,
  'reminders are created by the job, not by an admin');

-- A reminder is only true on its day: an older one waiting in the queue is closed, never sent.
delete from public.notifications where kind = 'expiry_reminder';
select public.fn_queue_expiry_reminders(now() - interval '1 day');
select public.fn_queue_expiry_reminders(now());
select is((select count(*)::int from public.notifications where kind = 'expiry_reminder' and sent_at is null), 4,
  'the reminders of yesterday and of today are waiting');
select is(
  (select array_agg(audience order by audience) from public.fn_push_claim_due(10)
    where kind = 'expiry_reminder' and scheduled_at = now()),
  array['expiring_d0', 'expiring_d2'], 'the reminders of today are claimed');
select is(
  (select count(*)::int from public.notifications
    where kind = 'expiry_reminder' and scheduled_at < now() and delivery ->> 'sent' = '0' and sent_at is not null), 2,
  'the reminders of yesterday are closed without being sent');

-- New tip notification on publication (checkbox) -------------------------------------------------
insert into public.tips (id, section_slug, created_by) values
  ('00000000-0000-4000-8000-0000000000a1', 'special-vip', '00000000-0000-4000-a000-000000000002'),
  ('00000000-0000-4000-8000-0000000000a2', 'football-tips', '00000000-0000-4000-a000-000000000002'),
  ('00000000-0000-4000-8000-0000000000a3', 'football-tips', '00000000-0000-4000-a000-000000000002');
select lives_ok($$ select public.admin_set_tip_notify('00000000-0000-4000-a000-000000000002', 'aal2', null,
  '00000000-0000-4000-8000-0000000000a1', true) $$, 'an editor ticks "notify on publication"');
select public.admin_set_tip_notify('00000000-0000-4000-a000-000000000002', 'aal2', null, '00000000-0000-4000-8000-0000000000a2', true);
update public.tips set status = 'published', published_at = now()
 where id in ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000a3');
select results_eq(
  $$ select audience, url from public.notifications where kind = 'new_tip' order by audience $$,
  $$ values ('all', '/s/football-tips'), ('vip', '/s/special-vip') $$,
  'publishing a ticked tip queues one notification: VIP section -> VIP audience, free -> all; unticked -> none');
select is_empty(
  $$ select 1 from public.notifications where kind = 'new_tip'
     and (body::text like '%CANARY%' or body::text ~* 'pick|analysis') $$,
  'INV-02: the notification names the section, never the tip content');
select throws_ok($$ select public.admin_set_tip_notify('00000000-0000-4000-a000-000000000002', 'aal2', null,
  '00000000-0000-4000-8000-0000000000a3', true) $$,
  'P0001', 'not_editable', 'the checkbox is set before publication');

select * from finish();
rollback;
