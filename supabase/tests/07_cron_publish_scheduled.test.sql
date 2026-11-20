-- T-18 (§7.7): publish-scheduled runs every minute through pg_cron. Needs the Supabase stack
-- (pg_cron is not available in the local embedded Postgres used without Docker).
begin;
create extension if not exists pgtap with schema extensions;

select plan(1);

select results_eq(
  $$ select schedule, command from cron.job where jobname = 'publish-scheduled' $$,
  $$ values ('* * * * *'::text, 'select public.fn_publish_scheduled()'::text) $$,
  'T-18: publish-scheduled is scheduled every minute'
);

select * from finish();
rollback;
