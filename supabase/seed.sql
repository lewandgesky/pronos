-- Development data only. Never real VIP content (INV-02).
-- Production parameters (plans, settings) live in migrations, not here.
-- The full set of sections and demo tips arrives in M1 (§14).

-- One VIP section so the canary tip has a home. M1 completes the list from §2.
insert into sections (slug, tier, kind, title, icon, sort_order, active)
values ('special-vip', 'vip', 'tips', '{"fr": "Special VIP", "en": "Special VIP"}', 'star', 1, true)
on conflict (slug) do nothing;

-- Canary for T-05 (M1): this string must never appear in a build artifact or served HTML.
-- It only exists inside a fake VIP tip, which is only ever served after a server-side access check.
insert into tips (id, section_slug, status, published_at, confidence, analysis, created_by)
values (
  '00000000-0000-4000-8000-00000000c0de',
  'special-vip',
  'published',
  now(),
  3,
  'CANARY_VIP_7f3a fake VIP analysis for leak detection',
  '00000000-0000-4000-8000-000000000000'
)
on conflict (id) do nothing;

insert into tip_legs (tip_id, position, sport, competition, home, away, kickoff_at, market, pick, odds)
values (
  '00000000-0000-4000-8000-00000000c0de',
  1,
  'football',
  'Canary League',
  'Canary Home',
  'Canary Away',
  now() + interval '1 day',
  '1x2',
  'CANARY_VIP_7f3a',
  1.850
)
on conflict (tip_id, position) do nothing;
