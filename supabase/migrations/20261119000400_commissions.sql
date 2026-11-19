-- §6.4 Commissions. Created only inside fn_confirm_payment (INV-11), one per payment.

create table commissions (
  id               uuid primary key default gen_random_uuid(),
  payment_order_id uuid not null unique references payments(order_id),  -- INV-11
  code             text not null references referral_codes(code),
  amount_xaf       integer not null check (amount_xaf >= 0),
  weeks            smallint not null check (weeks > 0),
  status           commission_status not null default 'pending',
  available_at     timestamptz not null,
  payout_id        uuid references payouts(id),
  created_at       timestamptz not null default now(),
  check (status <> 'paid' or payout_id is not null)
);
create index on commissions (code, status);
create index on commissions (status, available_at) where status = 'pending';

alter table commissions enable row level security;
alter table commissions force row level security;
revoke all on commissions from anon, authenticated;
