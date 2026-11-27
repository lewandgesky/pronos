-- §7.7: release-commissions (hourly) and sync-frozen (daily, O-03).
select cron.schedule('release-commissions', '7 * * * *', 'select public.fn_release_commissions()');
-- 02:30 UTC = 03:30 Africa/Douala, a quiet hour.
select cron.schedule('sync-frozen', '30 2 * * *', 'select public.fn_sync_frozen()');
