-- §6.3 Subscriptions, payments, webhook events.

-- No status column: active = banned_at is null and now() < expires_at + grace (§7.3).
-- Only fn_confirm_payment and admin_* functions write this table (INV-01).
create table subscriptions (
  phone_hash bytea primary key check (octet_length(phone_hash) = 32),
  expires_at timestamptz not null,
  banned_at  timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger subscriptions_touch_updated_at
  before update on subscriptions
  for each row execute function fn_touch_updated_at();

create table payments (
  order_id     uuid primary key default gen_random_uuid(),   -- idempotency key (INV-04)
  phone_hash   bytea not null check (octet_length(phone_hash) = 32),
  plan         plan_code not null references plans(code),
  amount_xaf   integer not null check (amount_xaf > 0),      -- frozen at creation (INV-05)
  ref_code     text references referral_codes(code),
  status       payment_status not null default 'pending',
  provider     text not null default 'moneyfusion',
  provider_ref text,
  claimed_at   timestamptz,  -- first session claim; afterwards: account recovery (§7.6)
  confirmed_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (provider, provider_ref)
);
create index on payments (phone_hash, created_at desc);
create index on payments (status, created_at) where status = 'pending';

create table webhook_events (
  id          bigint generated always as identity primary key,
  provider    text not null,
  dedupe_key  text not null,
  payload     jsonb not null,  -- WITHOUT phone number (the relay strips it, INV-03)
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error       text,
  unique (provider, dedupe_key)
);

alter table subscriptions enable row level security;
alter table subscriptions force row level security;
revoke all on subscriptions from anon, authenticated;

alter table payments enable row level security;
alter table payments force row level security;
revoke all on payments from anon, authenticated;

alter table webhook_events enable row level security;
alter table webhook_events force row level security;
revoke all on webhook_events from anon, authenticated;
