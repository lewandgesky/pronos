-- T-08 (§7.5): the ticket result is derived from its legs by a trigger.
-- one lost -> lost; else all void -> void; else any pending -> pending; else won (void ignored).
begin;
create extension if not exists pgtap with schema extensions;

select plan(10);

-- ticket(results[]): a draft ticket whose legs have the given results; returns the tip id.
create function pg_temp.ticket(p_results text[]) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into public.tips (section_slug, created_by) values ('football-tips', '00000000-0000-4000-a000-000000000009')
    returning id into v_id;
  insert into public.tip_legs (tip_id, position, sport, competition, home, away, kickoff_at, market, pick, odds, result)
  select v_id, i, 'football', 'L', 'H' || i, 'A' || i, now() + interval '1 day', '1x2', '1', 1.5, p_results[i]::public.result_status
  from generate_subscripts(p_results, 1) as i;
  return v_id;
end $$;

-- Two statements on purpose: a row inserted by a function called inside a query is not visible to
-- that same query's snapshot.
create function pg_temp.result_of(p_results text[]) returns text language plpgsql as $$
declare v_id uuid;
begin
  v_id := pg_temp.ticket(p_results);
  return (select result::text from public.tips where id = v_id);
end $$;

select is(pg_temp.result_of(array['won', 'lost', 'pending']), 'lost', 'T-08: an accumulator with one lost leg is lost');
select is(pg_temp.result_of(array['lost']), 'lost', 'T-08: a single lost match is lost');
select is(pg_temp.result_of(array['void', 'void']), 'void', 'T-08: all void is void');
select is(pg_temp.result_of(array['won', 'pending']), 'pending', 'T-08: one pending leg keeps the ticket pending');
select is(pg_temp.result_of(array['void', 'pending']), 'pending', 'T-08: void plus pending is pending');
select is(pg_temp.result_of(array['won', 'void']), 'won', 'T-08: void legs are ignored, the rest won');
select is(pg_temp.result_of(array['won', 'won', 'won']), 'won', 'T-08: all won is won');

create temp table t (id uuid);
insert into t values (pg_temp.ticket(array['pending', 'pending']));
update public.tip_legs set result = 'won' where tip_id = (select id from t) and position = 1;
select is((select result::text from public.tips where id = (select id from t)), 'pending',
  'the result is recomputed after each leg update');
update public.tip_legs set result = 'won' where tip_id = (select id from t) and position = 2;
select is((select result::text from public.tips where id = (select id from t)), 'won',
  'and becomes won once every leg is won');

-- Settling a published ticket is allowed (only result and score), and derivation still runs.
update public.tips set status = 'published', published_at = now() where id = (select id from t);
update public.tip_legs set result = 'lost', final_score = '0-1' where tip_id = (select id from t) and position = 2;
select is((select result::text from public.tips where id = (select id from t)), 'lost',
  'settling a leg of a published ticket updates its result');

select * from finish();
rollback;
