-- §6.8 Push subscriptions, notifications, rate limits, settings.

create table push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  phone_hash bytea not null references subscriptions(phone_hash),
  endpoint   text not null unique,
  keys       jsonb not null,  -- {p256dh, auth} from the browser PushSubscription
  platform   text not null default 'other' check (platform in ('android', 'ios', 'desktop', 'other')),
  created_at timestamptz not null default now()
);
create index on push_subscriptions (phone_hash);

create table notifications (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('new_tip', 'expiry_reminder', 'broadcast')),
  title        jsonb not null,  -- {"fr": "...", "en": "..."} (ADR-10)
  body         jsonb not null,
  audience     text not null check (audience in ('all', 'vip', 'free', 'expiring')),
  scheduled_at timestamptz,
  sent_at      timestamptz,
  created_by   uuid,            -- null for notifications created by scheduled jobs
  created_at   timestamptz not null default now()
);
create index on notifications (scheduled_at) where sent_at is null;

create table rate_limits (
  key          text not null,
  window_start timestamptz not null,
  hits         integer not null default 0 check (hits >= 0),
  primary key (key, window_start)
);

-- Atomic fixed-window counter. Returns true while the caller is within the limit.
create function rate_limit_hit(p_key text, p_limit integer, p_window interval)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_seconds double precision := extract(epoch from p_window);
  v_start   timestamptz;
  v_hits    integer;
begin
  if p_limit <= 0 or v_seconds <= 0 then
    raise exception 'rate_limit_hit: limit and window must be positive'
      using errcode = 'invalid_parameter_value';
  end if;
  v_start := to_timestamp(floor(extract(epoch from now()) / v_seconds) * v_seconds);
  insert into public.rate_limits as rl (key, window_start, hits)
  values (p_key, v_start, 1)
  on conflict (key, window_start) do update set hits = rl.hits + 1
  returning rl.hits into v_hits;
  return v_hits <= p_limit;
end;
$$;

create table settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);
create trigger settings_touch_updated_at
  before update on settings
  for each row execute function fn_touch_updated_at();

-- Defaults from §6.8 and §16. Changed later through admin_* functions only.
insert into settings (key, value) values
  ('grace_hours', '12'),                    -- O-04
  ('commission_retention_days', '7'),
  ('min_payout_xaf', '3000'),
  ('max_devices', '2'),
  ('kickoff_buffer_minutes', '5'),
  ('pending_payment_ttl_minutes', '30'),
  ('maintenance', 'false'),
  ('banner', 'null'),
  ('content_version', '0');

-- Typed reader for integer settings. Raises if the key is missing or not an integer.
create function fn_setting_int(p_key text) returns integer
language plpgsql
stable
set search_path = ''
as $$
declare
  v_value jsonb;
begin
  select value into v_value from public.settings where key = p_key;
  if v_value is null or jsonb_typeof(v_value) <> 'number' then
    raise exception 'setting % is missing or not a number', p_key
      using errcode = 'no_data_found';
  end if;
  return (v_value #>> '{}')::integer;
end;
$$;

alter table push_subscriptions enable row level security;
alter table push_subscriptions force row level security;
revoke all on push_subscriptions from anon, authenticated;

alter table notifications enable row level security;
alter table notifications force row level security;
revoke all on notifications from anon, authenticated;

alter table rate_limits enable row level security;
alter table rate_limits force row level security;
revoke all on rate_limits from anon, authenticated;

alter table settings enable row level security;
alter table settings force row level security;
revoke all on settings from anon, authenticated;
