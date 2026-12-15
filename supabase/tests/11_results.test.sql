-- M6: settlement of matches (§7.5), ticket result through settlement (T-08), corrections with a
-- reason and an audit row, and the track record computed by the database (§6.8, §8.1).
begin;
create extension if not exists pgtap with schema extensions;

select plan(29);

-- The seed ships settled demo tips (Old tips view, e2e). Set them aside so the counts below only
-- see this test's tickets (rolled back at the end).
update public.tips set status = 'cancelled', cancelled_reason = 'test isolation'
 where status = 'published' and result in ('won', 'lost', 'void');

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000001', 'super@test.local'),
  ('00000000-0000-4000-a000-000000000002', 'editor@test.local'),
  ('00000000-0000-4000-a000-000000000003', 'support@test.local');
insert into public.admin_users (user_id, role) values
  ('00000000-0000-4000-a000-000000000001', 'super_admin'),
  ('00000000-0000-4000-a000-000000000002', 'editor'),
  ('00000000-0000-4000-a000-000000000003', 'support');

-- A ticket with one leg per kickoff offset, then published `p_published_ago` ago (or left draft).
create function pg_temp.ticket(p_kickoffs interval[], p_status text default 'published',
                               p_published_ago interval default interval '3 hours',
                               p_section text default 'football-tips')
returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into public.tips (section_slug, created_by) values (p_section, '00000000-0000-4000-a000-000000000009')
    returning id into v_id;
  insert into public.tip_legs (tip_id, position, sport, competition, home, away, kickoff_at, market, pick, odds)
  select v_id, i, 'football', 'L', 'H' || i, 'A' || i, now() + p_kickoffs[i], '1x2', '1', 2.0
  from generate_subscripts(p_kickoffs, 1) as i;
  if p_status = 'published' then
    update public.tips set status = 'published', published_at = now() - p_published_ago where id = v_id;
  end if;
  return v_id;
end $$;
create function pg_temp.settle(p_actor text, p_tip uuid, p_pos int, p_result text,
                               p_score text default null, p_reason text default null)
returns void language sql as $$
  select public.admin_settle_leg(p_actor::uuid, 'aal2', '198.51.100.7', p_tip, p_pos::smallint,
                                 p_result::public.result_status, p_score, p_reason)
$$;
create function pg_temp.result(p_tip uuid) returns text language sql as $$
  select result::text from public.tips where id = p_tip
$$;
create temp table ids (name text primary key, id uuid not null);

insert into ids values ('acca', pg_temp.ticket(array[interval '-3 hours', interval '-2 hours']));
insert into ids values ('future', pg_temp.ticket(array[interval '2 hours']));
insert into ids values ('draft', pg_temp.ticket(array[interval '-3 hours'], 'draft'));

-- Settlement rules ---------------------------------------------------------------------------
select throws_ok($$ select pg_temp.settle('00000000-0000-4000-a000-000000000002', (select id from ids where name = 'future'), 1, 'won') $$,
  'P0001', 'kickoff_not_passed', 'a match is settled only after its kickoff');
select throws_ok($$ select pg_temp.settle('00000000-0000-4000-a000-000000000002', (select id from ids where name = 'draft'), 1, 'won') $$,
  'P0001', 'not_settleable', 'only published tickets are settled');
select throws_ok($$ select pg_temp.settle('00000000-0000-4000-a000-000000000002', (select id from ids where name = 'acca'), 9, 'won') $$,
  'P0001', 'leg_not_found', 'an unknown leg is refused');
select throws_ok($$ select pg_temp.settle('00000000-0000-4000-a000-000000000002', (select id from ids where name = 'acca'), 1, 'won', '2:1 after') $$,
  'P0001', 'invalid_score', 'a score is two numbers, home-away');
select throws_ok($$ select pg_temp.settle('00000000-0000-4000-a000-000000000002', (select id from ids where name = 'acca'), 1, 'pending') $$,
  'P0001', 'invalid_result', 'settling to pending is not a settlement');
select throws_ok($$ select pg_temp.settle('00000000-0000-4000-a000-000000000003', (select id from ids where name = 'acca'), 1, 'won') $$,
  '42501', 'forbidden', 'support cannot settle (§8.3: super_admin, editor)');
select throws_ok($$ select public.admin_settle_leg('00000000-0000-4000-a000-000000000002', 'aal1', null,
  (select id from ids where name = 'acca'), 1::smallint, 'won', null, null) $$,
  '42501', 'mfa_required', 'MFA is required');

create temp table cv as select (value #>> '{}')::int as v from public.settings where key = 'content_version';
select lives_ok($$ select pg_temp.settle('00000000-0000-4000-a000-000000000002', (select id from ids where name = 'acca'), 1, 'won', '2-1') $$,
  'an editor settles a match after its kickoff');
select results_eq(
  $$ select result::text, final_score from public.tip_legs where tip_id = (select id from ids where name = 'acca') and position = 1 $$,
  $$ values ('won', '2-1') $$, 'the leg gets its result and score');
select is(pg_temp.result((select id from ids where name = 'acca')), 'pending', 'T-08: one leg still pending keeps the ticket pending');
select is((select (value #>> '{}')::int from public.settings where key = 'content_version'), (select v + 1 from cv),
  'a settlement bumps content_version (public pages refresh at once)');
select results_eq(
  $$ select action, entity, before_data #>> '{leg,result}', after_data #>> '{leg,result}', after_data #>> '{ticket_result}'
     from public.admin_audit_log where action = 'tip.settle_leg' $$,
  $$ values ('tip.settle_leg', 'tip', 'pending', 'won', 'pending') $$,
  'the settlement is audited with before and after');

select pg_temp.settle('00000000-0000-4000-a000-000000000002', (select id from ids where name = 'acca'), 2, 'lost', '0-0');
select is(pg_temp.result((select id from ids where name = 'acca')), 'lost', 'T-08: an accumulator with a lost leg is lost');

-- Correction of a settled result: reason required, audited -----------------------------------
select throws_ok($$ select pg_temp.settle('00000000-0000-4000-a000-000000000002', (select id from ids where name = 'acca'), 2, 'won', '1-0') $$,
  'P0001', 'reason_required', 'correcting a settled match needs a reason');
select throws_ok($$ select pg_temp.settle('00000000-0000-4000-a000-000000000002', (select id from ids where name = 'acca'), 2, 'won', '1-0', ' ok ') $$,
  'P0001', 'reason_required', 'a reason has at least 3 characters');
select lives_ok($$ select pg_temp.settle('00000000-0000-4000-a000-000000000002', (select id from ids where name = 'acca'), 2, 'won', '1-0', 'Wrong score entered') $$,
  'a correction with a reason is accepted');
select is(pg_temp.result((select id from ids where name = 'acca')), 'won', 'T-08: after the correction the ticket is won');
select results_eq(
  $$ select before_data #>> '{leg,result}', after_data #>> '{leg,result}', after_data ->> 'reason'
     from public.admin_audit_log where action = 'tip.correct_result' $$,
  $$ values ('lost', 'won', 'Wrong score entered') $$,
  'the correction is audited with its reason');
select lives_ok($$ select pg_temp.settle('00000000-0000-4000-a000-000000000002', (select id from ids where name = 'acca'), 2, 'void', null, 'Match abandoned') $$,
  'a match can be corrected to void');
select is(pg_temp.result((select id from ids where name = 'acca')), 'won', 'T-08: void legs are ignored');

select results_eq(
  $$ select pick, odds::numeric, home from public.tip_legs where tip_id = (select id from ids where name = 'acca') order by position $$,
  $$ values ('1', 2.000::numeric, 'H1'), ('1', 2.000::numeric, 'H2') $$,
  'INV-06: settlement changes nothing but results and scores');

update public.tips set status = 'cancelled', cancelled_reason = 'test' where id = (select id from ids where name = 'future');
select throws_ok($$ select pg_temp.settle('00000000-0000-4000-a000-000000000002', (select id from ids where name = 'future'), 1, 'won') $$,
  'P0001', 'not_settleable', 'a cancelled ticket is never settled');

-- Track record on known data (computed by the database, never typed in) ----------------------
-- Start from a clean slate for the counts: the seed tips are pending and do not count.
create function pg_temp.settled(p_result text, p_ago interval) returns void language plpgsql as $$
declare v_id uuid;
begin
  v_id := pg_temp.ticket(array[interval '-1 hour' - p_ago], 'published', p_ago);
  perform pg_temp.settle('00000000-0000-4000-a000-000000000001', v_id, 1, p_result);
end $$;
select pg_temp.settled('won', interval '1 day');
select pg_temp.settled('won', interval '2 days');
select pg_temp.settled('lost', interval '3 days');
select pg_temp.settled('void', interval '3 days');
select pg_temp.settled('won', interval '20 days');
select pg_temp.settled('lost', interval '60 days');
-- 'acca' (won, published 3 hours ago) also counts: 7 days = 3 won / 1 lost + acca won.

select results_eq(
  $$ select (r #>> '{d7,settled}')::int, (r #>> '{d7,won}')::int, (r #>> '{d7,rate}')::numeric from (select public.fn_track_record() r) x $$,
  $$ values (4, 3, 75.0::numeric) $$,
  'track record 7 days: 3 won out of 4 settled = 75 % (void and pending excluded)');
select results_eq(
  $$ select (r #>> '{d30,settled}')::int, (r #>> '{d30,won}')::int, (r #>> '{d30,rate}')::numeric from (select public.fn_track_record() r) x $$,
  $$ values (5, 4, 80.0::numeric) $$,
  'track record 30 days: 4 / 5 = 80 %');
select results_eq(
  $$ select (r #>> '{all,settled}')::int, (r #>> '{all,won}')::int, (r #>> '{all,rate}')::numeric from (select public.fn_track_record() r) x $$,
  $$ values (6, 4, 66.7::numeric) $$,
  'track record overall: 4 / 6 = 66.7 % (rounded to one decimal)');
select is(
  (select jsonb_array_length(public.fn_track_record() -> 'recent')), 7,
  'recent results list the settled tickets, void included');
select is(
  (select array_agg(k order by k) from jsonb_object_keys(public.fn_track_record() #> '{recent,0}') k),
  array['legs', 'publishedAt', 'result', 'section', 'totalOdds'],
  'INV-02: recent results expose no team, pick or analysis');
select is(
  (select public.fn_track_record() #>> '{recent,0,totalOdds}')::numeric, 4.000::numeric,
  'the newest result first; total odds = product of the leg odds (2 x 2)');
-- T-11 structure still holds for the new admin function
select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'admin\_%' escape '\'
       and (p.prosrc not like '%fn_admin_assert(%' or p.prosrc not like '%fn_admin_audit(%') $$,
  'T-11: admin_settle_leg asserts the caller and writes the audit');

select * from finish();
rollback;
