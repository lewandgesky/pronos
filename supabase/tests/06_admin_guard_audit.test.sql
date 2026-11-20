-- T-11 (INV-07): every admin_* function writes one audit row (before/after) in the same
-- transaction; the database also refuses a caller without MFA (aal2) or without the role (INV-14).
begin;
create extension if not exists pgtap with schema extensions;

select plan(22);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000001', 'super@test.local'),
  ('00000000-0000-4000-a000-000000000002', 'editor@test.local'),
  ('00000000-0000-4000-a000-000000000003', 'support@test.local'),
  ('00000000-0000-4000-a000-000000000004', 'outsider@test.local');
insert into public.admin_users (user_id, role) values
  ('00000000-0000-4000-a000-000000000001', 'super_admin'),
  ('00000000-0000-4000-a000-000000000002', 'editor'),
  ('00000000-0000-4000-a000-000000000003', 'support');

create function pg_temp.legs(p_in interval default interval '1 day') returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('sport', 'football', 'competition', 'L', 'home', 'H',
    'away', 'A', 'kickoff_at', now() + p_in, 'market', '1x2', 'pick', '1', 'odds', 1.9))
$$;
create function pg_temp.audits(p_action text) returns integer language sql as $$
  select count(*)::int from public.admin_audit_log where action = p_action
$$;
create temp table ids (name text primary key, id uuid not null);

-- Structural guarantee: every admin_* function asserts the caller and writes the audit.
select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'admin\_%' escape '\'
       and (p.prosrc not like '%fn_admin_assert(%' or p.prosrc not like '%fn_admin_audit(%') $$,
  'T-11: every admin_* function calls fn_admin_assert and fn_admin_audit'
);
select isnt_empty(
  $$ select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'admin\_%' escape '\' $$,
  'the admin_* functions exist'
);

-- One audit row per call, with before and after ------------------------------------------------
insert into ids values ('a', public.admin_create_tip('00000000-0000-4000-a000-000000000002', 'aal2', '198.51.100.7',
  'football-tips', 3, 'x', pg_temp.legs()));
select is(pg_temp.audits('tip.create'), 1, 'T-11: admin_create_tip is audited');
select results_eq(
  $$ select admin_id, entity, entity_id, before_data is null, after_data ->> 'status', host(ip)
     from public.admin_audit_log where action = 'tip.create' $$,
  $$ values ('00000000-0000-4000-a000-000000000002'::uuid, 'tip', (select id::text from ids where name = 'a'),
             true, 'draft', '198.51.100.7') $$,
  'the audit row records who, what, after-state and IP'
);

select public.admin_update_draft_tip('00000000-0000-4000-a000-000000000002', 'aal2', null,
  (select id from ids where name = 'a'), 'football-tips', 4, 'y', pg_temp.legs());
select is(pg_temp.audits('tip.update_draft'), 1, 'T-11: admin_update_draft_tip is audited');

select public.admin_schedule_tip('00000000-0000-4000-a000-000000000002', 'aal2', null,
  (select id from ids where name = 'a'), now() + interval '1 hour', false);
select is(pg_temp.audits('tip.schedule'), 1, 'T-11: admin_schedule_tip is audited');

select public.admin_unschedule_tip('00000000-0000-4000-a000-000000000002', 'aal2', null, (select id from ids where name = 'a'));
select is(pg_temp.audits('tip.unschedule'), 1, 'T-11: admin_unschedule_tip is audited');

select public.admin_publish_tip('00000000-0000-4000-a000-000000000002', 'aal2', null, (select id from ids where name = 'a'), false);
select is(pg_temp.audits('tip.publish'), 1, 'T-11: admin_publish_tip is audited');
select results_eq(
  $$ select before_data ->> 'status', after_data ->> 'status' from public.admin_audit_log where action = 'tip.publish' $$,
  $$ values ('draft', 'published') $$,
  'the publish audit has the before and after states'
);

select public.admin_update_tip_analysis('00000000-0000-4000-a000-000000000002', 'aal2', null, (select id from ids where name = 'a'), 'z');
select is(pg_temp.audits('tip.update_analysis'), 1, 'T-11: admin_update_tip_analysis is audited');

insert into ids values ('dup', public.admin_duplicate_tip('00000000-0000-4000-a000-000000000002', 'aal2', null,
  (select id from ids where name = 'a')));
select is(pg_temp.audits('tip.duplicate'), 1, 'T-11: admin_duplicate_tip is audited');
select is((select status::text from public.tips where id = (select id from ids where name = 'dup')), 'draft',
  'a duplicate is a new draft');

select public.admin_cancel_tip('00000000-0000-4000-a000-000000000002', 'aal2', null, (select id from ids where name = 'a'), 'Postponed');
select is(pg_temp.audits('tip.cancel'), 1, 'T-11: admin_cancel_tip is audited');

select public.admin_delete_draft_tip('00000000-0000-4000-a000-000000000002', 'aal2', null, (select id from ids where name = 'dup'));
select is(pg_temp.audits('tip.delete_draft'), 1, 'T-11: admin_delete_draft_tip is audited');

select is(cardinality(public.admin_create_tips_bulk('00000000-0000-4000-a000-000000000002', 'aal2', null,
  jsonb_build_array(
    jsonb_build_object('section', 'football-tips', 'confidence', 3, 'analysis', null, 'legs', pg_temp.legs()),
    jsonb_build_object('section', 'basketball-tips', 'confidence', null, 'analysis', 'b', 'legs', pg_temp.legs())))),
  2, 'admin_create_tips_bulk creates every ticket of the batch');
select is(pg_temp.audits('tip.create_bulk'), 2, 'T-11: admin_create_tips_bulk audits each ticket');

-- A failed admin call leaves no audit row (same transaction) ------------------------------------
insert into ids values ('empty', public.admin_create_tip('00000000-0000-4000-a000-000000000002', 'aal2', null,
  'football-tips', null, null, '[]'));
select throws_ok($$ select public.admin_publish_tip('00000000-0000-4000-a000-000000000002', 'aal2', null,
                      (select id from ids where name = 'empty'), false) $$, 'P0001', 'no_legs', 'publish fails');
select is(pg_temp.audits('tip.publish'), 1, 'and the failed publish wrote no audit row');

-- INV-14 in the database: MFA and role -----------------------------------------------------------
select throws_ok($$ select public.admin_create_tip('00000000-0000-4000-a000-000000000001', 'aal1', null,
                      'football-tips', null, null, '[]') $$,
  '42501', 'mfa_required', 'T-13: even the super admin is refused without MFA (aal1)');
select throws_ok($$ select public.admin_create_tip('00000000-0000-4000-a000-000000000003', 'aal2', null,
                      'football-tips', null, null, '[]') $$,
  '42501', 'forbidden', 'T-12: support cannot write tips');
select throws_ok($$ select public.admin_create_tip('00000000-0000-4000-a000-000000000004', 'aal2', null,
                      'football-tips', null, null, '[]') $$,
  '42501', 'forbidden', 'a signed-in user who is not an admin is refused');
select throws_ok($$ select public.admin_create_tip(null, 'aal2', null, 'football-tips', null, null, '[]') $$,
  '42501', 'forbidden', 'no actor, no write');

select * from finish();
rollback;
