-- §7.7: expire-pending-payments every 15 minutes (pending -> expired after the TTL).
select cron.schedule('expire-pending-payments', '*/15 * * * *', 'select public.fn_expire_pending_payments()');
