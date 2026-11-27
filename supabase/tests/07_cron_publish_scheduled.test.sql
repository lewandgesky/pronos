-- T-18 (§7.7): publish-scheduled runs every minute through pg_cron. Needs the Supabase stack
-- (pg_cron is not available in the local embedded Postgres used without Docker).
begin;
create extension if not exists pgtap with schema extensions;

select plan(4);

select results_eq(
  $$ select schedule, command from cron.job where jobname = 'publish-scheduled' $$,
  $$ values ('* * * * *'::text, 'select public.fn_publish_scheduled()'::text) $$,
  'T-18: publish-scheduled is scheduled every minute'
);

select results_eq(
  $$ select schedule, command from cron.job where jobname = 'expire-pending-payments' $$,
  $$ values ('*/15 * * * *'::text, 'select public.fn_expire_pending_payments()'::text) $$,
  '§7.7: expire-pending-payments runs every 15 minutes'
);

select results_eq(
  $$ select schedule, command from cron.job where jobname = 'release-commissions' $$,
  $$ values ('7 * * * *'::text, 'select public.fn_release_commissions()'::text) $$,
  '§7.7: release-commissions runs every hour'
);

select results_eq(
  $$ select schedule, command from cron.job where jobname = 'sync-frozen' $$,
  $$ values ('30 2 * * *'::text, 'select public.fn_sync_frozen()'::text) $$,
  '§7.7: sync-frozen runs daily'
);

select * from finish();
rollback;
