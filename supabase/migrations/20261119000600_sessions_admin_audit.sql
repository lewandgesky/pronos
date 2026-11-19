-- §6.6 Device sessions, admin users, audit log.

create table device_sessions (
  id           uuid primary key default gen_random_uuid(),
  phone_hash   bytea not null references subscriptions(phone_hash),
  label        text,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at   timestamptz
);
create index on device_sessions (phone_hash) where revoked_at is null;

create table admin_users (
  user_id    uuid primary key references auth.users(id) on delete restrict,
  role       text not null check (role in ('super_admin', 'editor', 'support')),
  created_at timestamptz not null default now()
);

create table admin_audit_log (
  id          bigint generated always as identity primary key,
  admin_id    uuid not null,
  action      text not null,
  entity      text not null,
  entity_id   text,
  before_data jsonb,
  after_data  jsonb,
  ip          inet,
  at          timestamptz not null default now()
);
create index on admin_audit_log (entity, entity_id);
create index on admin_audit_log (admin_id, at desc);

-- INV-07: the audit log is append-only. UPDATE, DELETE and TRUNCATE are rejected for every role.
create function fn_reject_audit_mutation() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'admin_audit_log is append-only'
    using errcode = 'insufficient_privilege';
end;
$$;

create trigger admin_audit_log_no_update_delete
  before update or delete on admin_audit_log
  for each row execute function fn_reject_audit_mutation();

create trigger admin_audit_log_no_truncate
  before truncate on admin_audit_log
  for each statement execute function fn_reject_audit_mutation();

alter table device_sessions enable row level security;
alter table device_sessions force row level security;
revoke all on device_sessions from anon, authenticated;

alter table admin_users enable row level security;
alter table admin_users force row level security;
revoke all on admin_users from anon, authenticated;

alter table admin_audit_log enable row level security;
alter table admin_audit_log force row level security;
revoke all on admin_audit_log from anon, authenticated;
