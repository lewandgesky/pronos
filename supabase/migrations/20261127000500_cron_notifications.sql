-- §7.7 expiry-reminders: every day at 17:00 Africa/Douala (UTC+1 all year) = 16:00 UTC.
select cron.schedule('expiry-reminders', '0 16 * * *', 'select public.fn_queue_expiry_reminders()');

-- M7 push-dispatch: every minute, pg_net asks the web server to send the due notifications
-- (POST /api/push/dispatch). The URL and the shared secret live in Supabase Vault, never in this
-- file: create them once per environment (docs/runbooks/web-push.md):
--   select vault.create_secret('https://<web app>/api/push/dispatch', 'push_dispatch_url');
--   select vault.create_secret('<same value as PUSH_DISPATCH_SECRET>', 'push_dispatch_secret');
create extension if not exists pg_net with schema extensions;
select cron.schedule('push-dispatch', '* * * * *', $cmd$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'push_dispatch_url'),
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets
                                      where name = 'push_dispatch_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 50000)
  where exists (select 1 from vault.decrypted_secrets where name = 'push_dispatch_url')
    and exists (select 1 from public.notifications
                where sent_at is null and coalesce(scheduled_at, created_at) <= now())
$cmd$);
