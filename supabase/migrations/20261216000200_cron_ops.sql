-- M8 §7.7: cleanup every Sunday at 03:00 UTC.
select cron.schedule('cleanup', '0 3 * * 0', 'select public.fn_cleanup()');

-- M8 §7.7 reconcile-payments: every hour (the blueprint says daily; hourly because Fapshi never
-- retries a lost webhook, so a payer who closed the page would otherwise wait up to a day).
-- pg_net calls the Edge Function; its URL and shared secret live in Supabase Vault, never in
-- this file (docs/runbooks/payment-incident.md):
--   select vault.create_secret('https://<ref>.supabase.co/functions/v1/reconcile-payments',
--                              'reconcile_payments_url');
--   select vault.create_secret('<same value as RECONCILE_SECRET>', 'reconcile_payments_secret');
select cron.schedule('reconcile-payments', '17 * * * *', $cmd$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'reconcile_payments_url'),
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets
                                      where name = 'reconcile_payments_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 50000)
  where exists (select 1 from vault.decrypted_secrets where name = 'reconcile_payments_url')
    and exists (select 1 from public.fn_reconcile_candidates(1))
$cmd$);
