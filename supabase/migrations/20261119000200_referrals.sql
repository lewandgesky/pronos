-- §6.2 Referral codes, referrals, payouts.

create table referral_codes (
  code                    text primary key check (code ~ '^[A-Z0-9]{3,20}$'),
  owner_name              text not null,
  kind                    text not null check (kind in ('creator', 'ambassador')),
  owner_phone_hash        bytea check (owner_phone_hash is null or octet_length(owner_phone_hash) = 32),
  payout_contact_enc      bytea,          -- encrypted by the application, never plaintext
  first_pct               numeric(5,2),   -- creator: % of the first payment
  renewal_pct             numeric(5,2),   -- creator: % per renewed week
  first_flat_weekly_xaf   integer,        -- ambassador
  first_flat_monthly_xaf  integer,
  renewal_flat_weekly_xaf integer,
  cap_weeks               smallint not null check (cap_weeks > 0),
  active                  boolean not null default true,
  created_at              timestamptz not null default now(),
  check (
    (kind = 'creator' and first_pct is not null and renewal_pct is not null)
    or (kind = 'ambassador' and first_flat_weekly_xaf is not null
        and first_flat_monthly_xaf is not null and renewal_flat_weekly_xaf is not null)
  )
);

-- PK = one phone number, one referrer for life (INV-12).
create table referrals (
  referred_phone_hash bytea primary key check (octet_length(referred_phone_hash) = 32),
  referrer_code       text not null references referral_codes(code),
  weeks_credited      smallint not null default 0 check (weeks_credited >= 0),
  created_at          timestamptz not null default now()
);
create index on referrals (referrer_code);

create table payouts (
  id          uuid primary key default gen_random_uuid(),
  code        text not null references referral_codes(code),
  amount_xaf  integer not null check (amount_xaf > 0),
  status      text not null default 'requested' check (status in ('requested', 'paid', 'failed')),
  provider_ref text,
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  paid_at     timestamptz
);
create index on payouts (code, created_at desc);

alter table referral_codes enable row level security;
alter table referral_codes force row level security;
revoke all on referral_codes from anon, authenticated;

alter table referrals enable row level security;
alter table referrals force row level security;
revoke all on referrals from anon, authenticated;

alter table payouts enable row level security;
alter table payouts force row level security;
revoke all on payouts from anon, authenticated;
