-- Development data only. Never real VIP content (INV-02).
-- Production reference data (plans, settings, sections) lives in migrations, not here.
-- Kickoffs are relative to now() so the demo always shows upcoming matches.
-- Tips follow the real lifecycle: inserted as drafts, legs added, then published (INV-06 forbids
-- adding legs to a published tip).

-- Free demo tips -------------------------------------------------------------------------------
insert into tips (id, section_slug, status, published_at, confidence, analysis, created_by) values
  ('00000000-0000-4000-8000-00000000f001', 'favorite-tips',       'draft', null, 4,
   'Demo: home side unbeaten in five.', '00000000-0000-4000-8000-000000000000'),
  ('00000000-0000-4000-8000-00000000f002', 'football-tips',       'draft', null, 3,
   'Demo: both teams score often.',     '00000000-0000-4000-8000-000000000000'),
  ('00000000-0000-4000-8000-00000000f003', 'favorite-combo-tips', 'draft', null,  3,
   'Demo accumulator.',                 '00000000-0000-4000-8000-000000000000'),
  ('00000000-0000-4000-8000-00000000f004', 'basketball-tips',     'draft', null, 2,
   null,                                '00000000-0000-4000-8000-000000000000')
on conflict (id) do nothing;

insert into tip_legs (tip_id, position, sport, competition, home, away, kickoff_at, market, pick, odds) values
  ('00000000-0000-4000-8000-00000000f001', 1, 'football',   'Demo League',  'Demo United',  'Sample City',  now() + interval '1 day',              '1x2',          'Home win',      1.650),
  ('00000000-0000-4000-8000-00000000f002', 1, 'football',   'Demo Cup',     'Example FC',   'Placeholder',  now() + interval '1 day 2 hours',      'btts',         'Yes',           1.800),
  ('00000000-0000-4000-8000-00000000f003', 1, 'football',   'Demo League',  'Alpha Town',   'Beta Rovers',  now() + interval '20 hours',           'double_chance','1X',            1.300),
  ('00000000-0000-4000-8000-00000000f003', 2, 'football',   'Demo League',  'Gamma FC',     'Delta Athletic', now() + interval '22 hours',         'over_under',   'Over 2.5',      1.750),
  ('00000000-0000-4000-8000-00000000f004', 1, 'basketball', 'Demo Hoops',   'Demo Eagles',  'Sample Lions', now() + interval '1 day 4 hours',      'handicap',     'Eagles -4.5',   1.900)
on conflict (tip_id, position) do nothing;

-- VIP demo tips with the canary (T-05) ---------------------------------------------------------
-- CANARY_VIP_7f3a must never appear in a build artifact, served HTML or public cache. These tips
-- are only ever served after a server-side access check (M4).
insert into tips (id, section_slug, status, published_at, confidence, analysis, created_by) values
  ('00000000-0000-4000-8000-00000000c0de', 'special-vip', 'draft', null, 3,
   'CANARY_VIP_7f3a fake VIP analysis for leak detection', '00000000-0000-4000-8000-000000000000'),
  ('00000000-0000-4000-8000-00000000c0df', 'odds-50-vip', 'draft', null, 2,
   'CANARY_VIP_7f3a fake VIP accumulator', '00000000-0000-4000-8000-000000000000')
on conflict (id) do nothing;

insert into tip_legs (tip_id, position, sport, competition, home, away, kickoff_at, market, pick, odds) values
  ('00000000-0000-4000-8000-00000000c0de', 1, 'football', 'Canary League', 'Canary Home', 'Canary Away',
   now() + interval '1 day', '1x2', 'CANARY_VIP_7f3a', 1.850),
  ('00000000-0000-4000-8000-00000000c0df', 1, 'football', 'Canary League', 'Canary One',  'Canary Two',
   now() + interval '1 day', 'correct_score', 'CANARY_VIP_7f3a 2-1', 9.000),
  ('00000000-0000-4000-8000-00000000c0df', 2, 'football', 'Canary League', 'Canary Three', 'Canary Four',
   now() + interval '1 day 2 hours', 'correct_score', 'CANARY_VIP_7f3a 1-0', 6.500)
on conflict (tip_id, position) do nothing;

-- Publish every demo tip now that its legs exist ---------------------------------------------------
update tips set status = 'published', published_at = now() - case id
    when '00000000-0000-4000-8000-00000000f001' then interval '2 hours'
    when '00000000-0000-4000-8000-00000000f002' then interval '3 hours'
    when '00000000-0000-4000-8000-00000000f003' then interval '1 hour'
    when '00000000-0000-4000-8000-00000000f004' then interval '4 hours'
    else interval '0'
  end
where status = 'draft'
  and id in ('00000000-0000-4000-8000-00000000f001', '00000000-0000-4000-8000-00000000f002',
             '00000000-0000-4000-8000-00000000f003', '00000000-0000-4000-8000-00000000f004',
             '00000000-0000-4000-8000-00000000c0de', '00000000-0000-4000-8000-00000000c0df');
