-- M2: T-07 (INV-06, published tip immutable), publication checks (§7.5), T-18 (scheduled publish).
begin;
create extension if not exists pgtap with schema extensions;

select plan(37);

-- Fixtures --------------------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000001', 'super@test.local'),
  ('00000000-0000-4000-a000-000000000002', 'editor@test.local');
insert into public.admin_users (user_id, role) values
  ('00000000-0000-4000-a000-000000000001', 'super_admin'),
  ('00000000-0000-4000-a000-000000000002', 'editor');

create temp table ids (name text primary key, id uuid not null);
create temp table versions (name text primary key, v integer not null);

-- legs(odds[], kickoff offset): JSON array of football legs, as the admin BFF sends them.
create function pg_temp.legs(p_odds numeric[], p_in interval default interval '1 day') returns jsonb
language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'sport', 'football', 'competition', 'Test League', 'home', 'Home ' || i, 'away', 'Away ' || i,
    'kickoff_at', now() + p_in, 'market', '1x2', 'pick', '1', 'odds', p_odds[i]) order by i), '[]')
  from generate_subscripts(p_odds, 1) as i
$$;

create function pg_temp.version() returns integer language sql as $$
  select public.fn_setting_int('content_version')
$$;

-- Draft -> publish ------------------------------------------------------------------------------
insert into ids values ('t1', public.admin_create_tip(
  '00000000-0000-4000-a000-000000000002', 'aal2', null,
  'favorite-combo-tips', 3, 'Initial analysis', pg_temp.legs(array[1.5, 2.0])));

select is((select status::text from public.tips where id = (select id from ids where name = 't1')),
  'draft', 'admin_create_tip creates a draft');
select is((select count(*)::int from public.tip_legs where tip_id = (select id from ids where name = 't1')),
  2, 'with its legs, in order');

insert into versions values ('before_publish', pg_temp.version());
select lives_ok(
  $$ select public.admin_publish_tip('00000000-0000-4000-a000-000000000002', 'aal2', null,
       (select id from ids where name = 't1'), false) $$,
  'an editor publishes a draft');
select results_eq(
  $$ select status::text, published_at is not null from public.tips where id = (select id from ids where name = 't1') $$,
  $$ values ('published', true) $$,
  'the tip is published with a publication time');
select is(pg_temp.version(), (select v + 1 from versions where name = 'before_publish'),
  'publishing increments content_version');

-- T-07: published tip is immutable --------------------------------------------------------------
select throws_ok($$ delete from public.tip_legs where tip_id = (select id from ids where name = 't1') $$,
  'P0001', 'tip_immutable', 'T-07: legs of a published tip cannot be deleted');
select throws_ok($$ delete from public.tips where id = (select id from ids where name = 't1') $$,
  'P0001', 'only_drafts_deletable', 'T-07: a published tip cannot be deleted');
select throws_ok($$ update public.tip_legs set pick = '2' where tip_id = (select id from ids where name = 't1') $$,
  'P0001', 'tip_immutable', 'T-07: the pick of a published tip cannot change');
select throws_ok($$ update public.tip_legs set odds = 3 where tip_id = (select id from ids where name = 't1') $$,
  'P0001', 'tip_immutable', 'T-07: the odds of a published tip cannot change');
select throws_ok($$ update public.tip_legs set home = 'Other' where tip_id = (select id from ids where name = 't1') $$,
  'P0001', 'tip_immutable', 'T-07: the teams of a published tip cannot change');
select throws_ok($$ update public.tip_legs set kickoff_at = now() + interval '2 days'
                    where tip_id = (select id from ids where name = 't1') $$,
  'P0001', 'tip_immutable', 'T-07: the kickoff of a published tip cannot change');
select throws_ok($$ insert into public.tip_legs (tip_id, position, sport, competition, home, away, kickoff_at, market, pick, odds)
                    values ((select id from ids where name = 't1'), 3, 'football', 'L', 'A', 'B', now() + interval '1 day', '1x2', '1', 1.5) $$,
  'P0001', 'tip_immutable', 'T-07: no leg can be added to a published tip');
select throws_ok($$ update public.tips set section_slug = 'football-tips' where id = (select id from ids where name = 't1') $$,
  'P0001', 'tip_immutable', 'T-07: the section of a published tip cannot change');
select throws_ok($$ update public.tips set confidence = 5 where id = (select id from ids where name = 't1') $$,
  'P0001', 'tip_immutable', 'T-07: the confidence of a published tip cannot change');
select throws_ok($$ update public.tips set status = 'draft' where id = (select id from ids where name = 't1') $$,
  'P0001', 'invalid_transition', 'a published tip cannot go back to draft');
select throws_ok($$ update public.tips set status = 'cancelled' where id = (select id from ids where name = 't1') $$,
  '23514', null, 'T-07: cancelling without a reason is refused by the schema');
select throws_ok($$ select public.admin_cancel_tip('00000000-0000-4000-a000-000000000002', 'aal2', null,
                      (select id from ids where name = 't1'), '  ') $$,
  'P0001', 'reason_required', 'T-07: admin_cancel_tip requires a reason');

select lives_ok($$ select public.admin_update_tip_analysis('00000000-0000-4000-a000-000000000002', 'aal2', null,
                     (select id from ids where name = 't1'), 'Updated analysis') $$,
  'only the analysis of a published tip may change');
select is((select analysis from public.tips where id = (select id from ids where name = 't1')),
  'Updated analysis', 'and the new analysis is stored');

insert into versions values ('before_cancel', pg_temp.version());
select lives_ok($$ select public.admin_cancel_tip('00000000-0000-4000-a000-000000000002', 'aal2', null,
                     (select id from ids where name = 't1'), 'Match postponed') $$,
  'a published tip is cancelled with a reason');
select results_eq(
  $$ select status::text, cancelled_reason from public.tips where id = (select id from ids where name = 't1') $$,
  $$ values ('cancelled', 'Match postponed') $$, 'the tip is cancelled and keeps its reason');
select is(pg_temp.version(), (select v + 1 from versions where name = 'before_cancel'),
  'cancelling increments content_version');
select throws_ok($$ update public.tips set analysis = 'x' where id = (select id from ids where name = 't1') $$,
  'P0001', 'tip_immutable', 'a cancelled tip is final');

-- Drafts are deletable ---------------------------------------------------------------------------
insert into ids values ('t2', public.admin_create_tip(
  '00000000-0000-4000-a000-000000000002', 'aal2', null, 'football-tips', null, null, pg_temp.legs(array[1.8])));
select lives_ok($$ select public.admin_delete_draft_tip('00000000-0000-4000-a000-000000000002', 'aal2', null,
                     (select id from ids where name = 't2')) $$, 'a draft can be deleted');
select is((select count(*)::int from public.tips where id = (select id from ids where name = 't2')),
  0, 'and is gone with its legs');

-- Publication checks (§7.5) ----------------------------------------------------------------------
insert into ids values ('empty', public.admin_create_tip(
  '00000000-0000-4000-a000-000000000002', 'aal2', null, 'football-tips', null, null, '[]'));
select throws_ok($$ select public.admin_publish_tip('00000000-0000-4000-a000-000000000002', 'aal2', null,
                      (select id from ids where name = 'empty'), false) $$,
  'P0001', 'no_legs', 'a ticket without any match cannot be published');

insert into ids values ('soon', public.admin_create_tip(
  '00000000-0000-4000-a000-000000000002', 'aal2', null, 'football-tips', null, null,
  pg_temp.legs(array[1.8], interval '2 minutes')));
select throws_ok($$ select public.admin_publish_tip('00000000-0000-4000-a000-000000000002', 'aal2', null,
                      (select id from ids where name = 'soon'), false) $$,
  'P0001', 'kickoff_too_soon', 'a kickoff earlier than now + kickoff_buffer_minutes is refused');

select throws_ok($$ select public.admin_create_tip('00000000-0000-4000-a000-000000000002', 'aal2', null,
                      'privacy-policy', null, null, pg_temp.legs(array[1.5])) $$,
  'P0001', 'section_not_tips', 'no tip can be created in a static page section');

insert into ids values ('low', public.admin_create_tip(
  '00000000-0000-4000-a000-000000000002', 'aal2', null, 'odds-20-tips', null, null, pg_temp.legs(array[1.5, 2.0])));
select throws_ok($$ select public.admin_publish_tip('00000000-0000-4000-a000-000000000002', 'aal2', null,
                      (select id from ids where name = 'low'), false) $$,
  'P0001', 'odds_below_threshold', 'total odds 3.00 under the +20 threshold is a blocking warning (O-11)');
select throws_ok($$ select public.admin_publish_tip('00000000-0000-4000-a000-000000000002', 'aal2', null,
                      (select id from ids where name = 'low'), true) $$,
  'P0001', 'force_requires_super_admin', 'an editor cannot force the threshold');
select lives_ok($$ select public.admin_publish_tip('00000000-0000-4000-a000-000000000001', 'aal2', null,
                     (select id from ids where name = 'low'), true) $$,
  'the super admin can force it');

-- T-18: scheduled publication --------------------------------------------------------------------
insert into ids values ('t3', public.admin_create_tip(
  '00000000-0000-4000-a000-000000000002', 'aal2', null, 'football-tips', 4, null, pg_temp.legs(array[1.7])));
select throws_ok($$ select public.admin_schedule_tip('00000000-0000-4000-a000-000000000002', 'aal2', null,
                      (select id from ids where name = 't3'), now() - interval '1 minute', false) $$,
  'P0001', 'publish_at_in_past', 'a tip cannot be scheduled in the past');
select lives_ok($$ select public.admin_schedule_tip('00000000-0000-4000-a000-000000000002', 'aal2', null,
                     (select id from ids where name = 't3'), now() + interval '1 hour', false) $$,
  'an editor schedules a tip');
-- Time passes: the scheduled time is now due.
update public.tips set publish_at = now() - interval '1 second' where id = (select id from ids where name = 't3');

insert into ids values ('t4', public.admin_create_tip(
  '00000000-0000-4000-a000-000000000002', 'aal2', null, 'football-tips', 4, null,
  pg_temp.legs(array[1.7], interval '3 minutes')));
update public.tips set status = 'scheduled', publish_at = now() - interval '1 second'
  where id = (select id from ids where name = 't4');

insert into versions values ('before_cron', pg_temp.version());
select is(public.fn_publish_scheduled(), 1, 'T-18: fn_publish_scheduled publishes the one valid due tip');
select is((select status::text from public.tips where id = (select id from ids where name = 't3')),
  'published', 'T-18: the scheduled tip is now published');
select is(pg_temp.version(), (select v + 1 from versions where name = 'before_cron'),
  'T-18: and content_version is incremented');
select is((select status::text from public.tips where id = (select id from ids where name = 't4')),
  'draft', 'a due tip whose kickoff became too close goes back to draft instead of publishing');

select * from finish();
rollback;
