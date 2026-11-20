-- §7.7 / T-18: publish due scheduled tips every minute, inside the database (decision M2: pg_cron,
-- no HTTP between the database and the web server; caches key on content_version).
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;

select cron.schedule('publish-scheduled', '* * * * *', 'select public.fn_publish_scheduled()');
