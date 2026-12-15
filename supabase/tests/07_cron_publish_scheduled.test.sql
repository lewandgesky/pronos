-- T-18 (§7.7): publish-scheduled runs every minute through pg_cron. Needs the Supabase stack
-- (pg_cron is not available in the local embedded Postgres used without Docker).
begin;
create extension if not exists pgtap with schema extensions;

select plan(6);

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

select results_eq(
  $$ select schedule, command from cron.job where jobname = 'expiry-reminders' $$,
  $$ values ('0 16 * * *'::text, 'select public.fn_queue_expiry_reminders()'::text) $$,
  '§7.7: expiry-reminders runs daily at 17:00 Africa/Douala (16:00 UTC)'
);

select results_eq(
  $$ select schedule from cron.job where jobname = 'push-dispatch' $$,
  $$ values ('* * * * *'::text) $$,
  'M7: push-dispatch runs every minute'
);

select * from finish();
rollback;
