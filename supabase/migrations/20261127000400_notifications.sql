-- M7: Web Push (§7.7, §8.1, §8.3, §11). Subscriptions are tied to a device session; notifications
-- are queued here and sent by the web server (POST /api/push/dispatch, VAPID key server-side only,
-- INV-09), called every minute by pg_cron. No phone number ever leaves the database: targets are
-- endpoints, the send log keeps counts only.

-- Schema additions -------------------------------------------------------------------------------
alter table push_subscriptions add column locale text not null default 'fr' check (locale in ('fr', 'en'));
alter table push_subscriptions add column updated_at timestamptz not null default now();

alter table notifications add column url text not null default '/' check (url ~ '^/[A-Za-z0-9/_?=&.-]*$');
alter table notifications add column delivery jsonb;  -- {"sent", "failed", "purged"} counts only
-- Reminder audiences (Douala calendar days), reserved to the expiry-reminders job.
alter table notifications drop constraint notifications_audience_check;
alter table notifications add constraint notifications_audience_check
  check (audience in ('all', 'vip', 'free', 'expiring', 'expiring_d2', 'expiring_d0'));
create index on notifications (kind, audience, created_at desc);

-- "Notify on publication" checkbox of a tip (§7.5 effects).
alter table tips add column notify_on_publish boolean not null default false;

-- Push services a server may call (SSRF guard: the dispatcher POSTs to the stored endpoint).
create function fn_push_endpoint_allowed(p_endpoint text) returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_endpoint ~ ('^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|'
                       || '[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com|'
                       || 'web\.push\.apple\.com)/')
     and length(p_endpoint) <= 1024
$$;

-- POST /api/push/subscribe (§8.1: session) ------------------------------------------------------
-- Returns false when the session is unknown or revoked. One row per endpoint (re-subscribing moves
-- it to the current session's number and refreshes its keys).
create function fn_push_subscribe(
  p_session uuid, p_endpoint text, p_p256dh text, p_auth text, p_platform text, p_locale text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone bytea;
begin
  if not public.fn_push_endpoint_allowed(p_endpoint) then
    raise exception 'invalid_endpoint' using errcode = 'P0001';
  end if;
  if p_p256dh !~ '^[A-Za-z0-9_-]{1,200}$' or p_auth !~ '^[A-Za-z0-9_-]{1,100}$' then
    raise exception 'invalid_keys' using errcode = 'P0001';
  end if;
  select phone_hash into v_phone from public.device_sessions
   where id = p_session and revoked_at is null;
  if v_phone is null then
    return false;
  end if;
  insert into public.push_subscriptions (phone_hash, endpoint, keys, platform, locale)
  values (v_phone, p_endpoint, jsonb_build_object('p256dh', p_p256dh, 'auth', p_auth),
          case when p_platform in ('android', 'ios', 'desktop') then p_platform else 'other' end,
          case when p_locale = 'en' then 'en' else 'fr' end)
  on conflict (endpoint) do update
     set phone_hash = excluded.phone_hash, keys = excluded.keys, platform = excluded.platform,
         locale = excluded.locale, updated_at = now();
  return true;
end;
$$;

create function fn_push_unsubscribe(p_endpoint text) returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = p_endpoint
$$;

-- Audience -> endpoints ----------------------------------------------------------------------------
-- all: every endpoint; vip: active subscription (§7.3); free: no active subscription; expiring:
-- active and ending within 48 h; expiring_d2 / expiring_d0: not banned, access ending two days
-- later / the same day, in Africa/Douala calendar days (ADR-07).
create function fn_notification_targets(p_notification uuid, p_now timestamptz default now())
returns table (id uuid, endpoint text, p256dh text, auth text, locale text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_audience text;
  v_today    date := (p_now at time zone 'Africa/Douala')::date;
  v_grace    interval := make_interval(hours => public.fn_setting_int('grace_hours'));
begin
  select audience into v_audience from public.notifications where notifications.id = p_notification;
  return query
  select ps.id, ps.endpoint, ps.keys ->> 'p256dh', ps.keys ->> 'auth', ps.locale
  from public.push_subscriptions ps
  left join public.subscriptions s on s.phone_hash = ps.phone_hash
  where case v_audience
    when 'all' then true
    when 'vip' then s.banned_at is null and p_now < s.expires_at + v_grace
    when 'free' then not (s.banned_at is null and p_now < s.expires_at + v_grace)
    when 'expiring' then s.banned_at is null and s.expires_at > p_now
                         and s.expires_at <= p_now + interval '48 hours'
    when 'expiring_d2' then s.banned_at is null
                         and (s.expires_at at time zone 'Africa/Douala')::date = v_today + 2
    when 'expiring_d0' then s.banned_at is null
                         and (s.expires_at at time zone 'Africa/Douala')::date = v_today
    else false
  end;
end;
$$;

-- Dispatch (called by the web server) --------------------------------------------------------------
-- Claims due notifications once (sent_at set in the same statement, SKIP LOCKED for overlapping runs).
create function fn_push_claim_due(p_limit integer) returns setof public.notifications
language sql
security definer
set search_path = ''
as $$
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

-- Endpoints answered 404 or 410 by the push service are gone for good.
create function fn_push_purge(p_ids uuid[]) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from public.push_subscriptions where id = any (p_ids);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create function fn_push_record_delivery(p_notification uuid, p_sent integer, p_failed integer, p_purged integer)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.notifications
     set delivery = jsonb_build_object('sent', p_sent, 'failed', p_failed, 'purged', p_purged)
   where id = p_notification
$$;

-- §7.7 expiry-reminders (daily 17:00 Africa/Douala): J-2 and J-0 ---------------------------------
create function fn_queue_expiry_reminders(p_now timestamptz default now()) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (p_now at time zone 'Africa/Douala')::date;
  v_count integer := 0;
  v_aud   text;
begin
  foreach v_aud in array array['expiring_d2', 'expiring_d0'] loop
    if not exists (
      select 1 from public.notifications
       where kind = 'expiry_reminder' and audience = v_aud
         and (coalesce(scheduled_at, created_at) at time zone 'Africa/Douala')::date = v_today) then
      insert into public.notifications (kind, title, body, audience, scheduled_at, url)
      values ('expiry_reminder',
        case v_aud when 'expiring_d2'
          then '{"fr": "Votre accès VIP se termine dans 2 jours", "en": "Your VIP access ends in 2 days"}'::jsonb
          else '{"fr": "Votre accès VIP se termine aujourd''hui", "en": "Your VIP access ends today"}'::jsonb end,
        '{"fr": "Renouvelez pour garder tous les pronos VIP.", "en": "Renew to keep every VIP tip."}'::jsonb,
        v_aud, p_now, '/package');
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- §7.5 effects: notification of a new tip when the box was ticked -------------------------------
-- Names the section only, never the tip content (INV-02). VIP section -> VIP audience, else all.
create function fn_tips_notify_on_publish() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_section public.sections%rowtype;
begin
  select * into v_section from public.sections where slug = new.section_slug;
  insert into public.notifications (kind, title, body, audience, scheduled_at, url, created_by)
  values ('new_tip',
    '{"fr": "Nouveau prono", "en": "New tip"}'::jsonb,
    jsonb_build_object('fr', 'Nouveau prono dans « ' || (v_section.title ->> 'fr') || ' »',
                       'en', 'New tip in "' || (v_section.title ->> 'en') || '"'),
    case when v_section.tier = 'vip' then 'vip' else 'all' end,
    now(), '/s/' || new.section_slug, null);
  return null;
end;
$$;

create trigger tips_notify_on_publish
  after update of status on tips
  for each row
  when (new.status = 'published' and old.status is distinct from 'published' and new.notify_on_publish)
  execute function fn_tips_notify_on_publish();

-- Admin (§8.3 Notifications: super_admin, editor) ---------------------------------------------------
create function admin_create_notification(
  p_actor uuid, p_aal text, p_ip inet, p_title jsonb, p_body jsonb, p_audience text,
  p_scheduled_at timestamptz, p_url text
) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin', 'editor']);
  if p_audience is null or p_audience not in ('all', 'vip', 'free', 'expiring') then
    raise exception 'invalid_audience' using errcode = 'P0001';
  end if;
  if nullif(btrim(p_title ->> 'fr'), '') is null or nullif(btrim(p_title ->> 'en'), '') is null
     or nullif(btrim(p_body ->> 'fr'), '') is null or nullif(btrim(p_body ->> 'en'), '') is null
     or length(p_title ->> 'fr') > 80 or length(p_title ->> 'en') > 80
     or length(p_body ->> 'fr') > 240 or length(p_body ->> 'en') > 240 then
    raise exception 'invalid_text' using errcode = 'P0001';
  end if;
  if coalesce(p_url, '/') !~ '^/[A-Za-z0-9/_?=&.-]*$' then
    raise exception 'invalid_url' using errcode = 'P0001';
  end if;
  if p_scheduled_at is not null and p_scheduled_at < now() - interval '1 minute' then
    raise exception 'scheduled_in_past' using errcode = 'P0001';
  end if;

  insert into public.notifications (kind, title, body, audience, scheduled_at, url, created_by)
  values ('broadcast',
          jsonb_build_object('fr', btrim(p_title ->> 'fr'), 'en', btrim(p_title ->> 'en')),
          jsonb_build_object('fr', btrim(p_body ->> 'fr'), 'en', btrim(p_body ->> 'en')),
          p_audience, coalesce(p_scheduled_at, now()), coalesce(p_url, '/'), p_actor)
  returning id into v_id;

  perform public.fn_admin_audit(p_actor, 'notification.create', 'notification', v_id::text, null,
    (select to_jsonb(n) - 'delivery' from public.notifications n where n.id = v_id), p_ip);
  return v_id;
end;
$$;

create function admin_set_tip_notify(p_actor uuid, p_aal text, p_ip inet, p_tip uuid, p_notify boolean)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_tip public.tips%rowtype;
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin', 'editor']);
  select * into v_tip from public.tips where id = p_tip for update;
  if not found then
    raise exception 'tip_not_found' using errcode = 'P0001';
  end if;
  if v_tip.status not in ('draft', 'scheduled') then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  update public.tips set notify_on_publish = coalesce(p_notify, false) where id = p_tip;
  perform public.fn_admin_audit(p_actor, 'tip.set_notify', 'tip', p_tip::text,
    jsonb_build_object('notify_on_publish', v_tip.notify_on_publish),
    jsonb_build_object('notify_on_publish', coalesce(p_notify, false)), p_ip);
end;
$$;

create function fn_admin_list_notifications(p_actor uuid, p_aal text)
returns table (id uuid, kind text, title jsonb, body jsonb, audience text, url text,
               scheduled_at timestamptz, sent_at timestamptz, delivery jsonb, created_at timestamptz)
language plpgsql
stable
set search_path = ''
as $$
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin', 'editor']);
  return query
  select n.id, n.kind, n.title, n.body, n.audience, n.url, n.scheduled_at, n.sent_at, n.delivery, n.created_at
  from public.notifications n
  order by coalesce(n.scheduled_at, n.created_at) desc
  limit 100;
end;
$$;

-- Privileges: server role only (INV-08).
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function
  fn_push_endpoint_allowed(text),
  fn_push_subscribe(uuid, text, text, text, text, text),
  fn_push_unsubscribe(text),
  fn_notification_targets(uuid, timestamptz),
  fn_push_claim_due(integer),
  fn_push_purge(uuid[]),
  fn_push_record_delivery(uuid, integer, integer, integer),
  fn_queue_expiry_reminders(timestamptz),
  admin_create_notification(uuid, text, inet, jsonb, jsonb, text, timestamptz, text),
  admin_set_tip_notify(uuid, text, inet, uuid, boolean),
  fn_admin_list_notifications(uuid, text)
to service_role;
