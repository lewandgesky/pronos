-- §6.1 Types and plans.

create extension if not exists pgcrypto with schema extensions;

create type plan_code as enum ('weekly', 'monthly');
create type payment_status as enum ('pending', 'confirmed', 'failed', 'expired', 'refunded');
create type tier as enum ('free', 'vip');
create type tip_status as enum ('draft', 'scheduled', 'published', 'cancelled');
create type result_status as enum ('pending', 'won', 'lost', 'void');
create type commission_status as enum ('pending', 'available', 'frozen', 'paid', 'void');

create table plans (
  code          plan_code primary key,
  price_xaf     integer not null check (price_xaf > 0),
  duration_days integer not null check (duration_days > 0),
  plan_weeks    integer not null check (plan_weeks > 0),  -- O-01: monthly = 4 weeks
  active        boolean not null default true
);

-- Prices are business parameters (cahier des charges v3.0). Changed later via admin_* functions only.
insert into plans (code, price_xaf, duration_days, plan_weeks, active) values
  ('weekly', 600, 7, 1, true),
  ('monthly', 2000, 30, 4, true);

alter table plans enable row level security;
alter table plans force row level security;
revoke all on plans from anon, authenticated;

-- Generic updated_at maintenance, reused by later tables.
create function fn_touch_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
