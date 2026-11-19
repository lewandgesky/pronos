-- §6.5 Content: sections, tips (tickets), tip_legs (matches).
-- Read-only-after-publish triggers (INV-06) and result derivation (§7.5) arrive in M2/M6.

create table sections (
  slug           text primary key check (slug ~ '^[a-z0-9-]+$'),
  tier           tier not null,
  kind           text not null default 'tips' check (kind in ('tips', 'page')),
  title          jsonb not null,  -- {"fr": "...", "en": "..."}
  icon           text not null,
  sort_order     integer not null default 0,
  min_total_odds numeric(7,2),    -- e.g. 50 for "+50 Odds VIP"
  active         boolean not null default true
);

-- One "ticket": a single match or an accumulator.
create table tips (
  id               uuid primary key default gen_random_uuid(),
  section_slug     text not null references sections(slug),
  status           tip_status not null default 'draft',
  publish_at       timestamptz,
  published_at     timestamptz,
  confidence       smallint check (confidence between 1 and 5),
  analysis         text,
  result           result_status not null default 'pending',  -- derived from legs (§7.5)
  cancelled_reason text,
  created_by       uuid not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (status <> 'cancelled' or cancelled_reason is not null),
  check (status <> 'scheduled' or publish_at is not null),
  check (status <> 'published' or published_at is not null)
);
create index on tips (section_slug, status, published_at desc);
create index on tips (publish_at) where status = 'scheduled';
create trigger tips_touch_updated_at
  before update on tips
  for each row execute function fn_touch_updated_at();

-- One match (leg) of a ticket.
create table tip_legs (
  id          uuid primary key default gen_random_uuid(),
  tip_id      uuid not null references tips(id) on delete restrict,
  position    smallint not null check (position > 0),
  sport       text not null check (sport in ('football', 'basketball')),
  competition text not null,
  home        text not null,
  away        text not null,
  kickoff_at  timestamptz not null,
  market      text not null check (market in ('1x2', 'double_chance', 'over_under', 'btts',
                                              'correct_score', 'htft', 'handicap', 'other')),
  pick        text not null,
  odds        numeric(7,3) not null check (odds > 1),
  result      result_status not null default 'pending',
  final_score text,
  unique (tip_id, position)
);

alter table sections enable row level security;
alter table sections force row level security;
revoke all on sections from anon, authenticated;

alter table tips enable row level security;
alter table tips force row level security;
revoke all on tips from anon, authenticated;

alter table tip_legs enable row level security;
alter table tip_legs force row level security;
revoke all on tip_legs from anon, authenticated;
