-- M7 fix: an expiry reminder ("ends today", "ends in 2 days") is only true on its Douala day. When
-- push-dispatch was not running (not configured yet, outage), the waiting ones must never reach
-- the subscribers whose access ends on a later day: they are closed without being sent.
create or replace function fn_push_claim_due(p_limit integer) returns setof public.notifications
language sql
security definer
set search_path = ''
as $$
  update public.notifications
     set sent_at = now(), delivery = '{"sent": 0, "failed": 0, "purged": 0}'::jsonb
   where sent_at is null
     and kind = 'expiry_reminder'
     and (coalesce(scheduled_at, created_at) at time zone 'Africa/Douala')::date
         < (now() at time zone 'Africa/Douala')::date;

  update public.notifications n
     set sent_at = now()
   where n.id in (
     select id from public.notifications
      where sent_at is null and coalesce(scheduled_at, created_at) <= now()
      order by coalesce(scheduled_at, created_at)
      limit greatest(p_limit, 0)
      for update skip locked)
  returning n.*
$$;
