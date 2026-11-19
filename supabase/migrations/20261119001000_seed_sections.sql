-- M1: hub cards from blueprint §2 and the reference captures (docs/reference/).
-- Sections are reference data needed in every environment (like `plans`), so they live in a
-- migration rather than in seed.sql. Titles, icons and order are edited later via admin_* (M2).
-- `icon` is a key of the SVG icon set in packages/ui. Colour comes from the tier (Free green,
-- VIP gold) and from `kind = 'page'` (navy), never from the database.

insert into sections (slug, tier, kind, title, icon, sort_order, min_total_odds, active) values
  ('favorite-tips',       'free', 'tips', '{"fr": "Pronos favoris",     "en": "Favorite Tips"}',       'crown-star',  10, null,  true),
  ('football-tips',       'free', 'tips', '{"fr": "Pronos foot",        "en": "Football Tips"}',       'football',    20, null,  true),
  ('favorite-combo-tips', 'free', 'tips', '{"fr": "Combinés favoris",   "en": "Favorite Combo Tips"}', 'combo-balls', 30, null,  true),
  ('odds-20-tips',        'free', 'tips', '{"fr": "Cotes +20",          "en": "+20 Odds Tips"}',       'trend-up',    40, 20.00, true),
  ('basketball-tips',     'free', 'tips', '{"fr": "Pronos basket",      "en": "Basketball Tips"}',     'hoop',        50, null,  true),
  ('over-under-tips',     'free', 'tips', '{"fr": "Over/Under",         "en": "Over/Under Tips"}',     'bolt',        60, null,  true),
  ('single-match',        'free', 'tips', '{"fr": "Match unique",       "en": "Single Match"}',        'target',      70, null,  true),
  ('privacy-policy',      'free', 'page', '{"fr": "Confidentialité",    "en": "Privacy Policy"}',      'shield-info', 80, null,  true),
  ('special-vip',         'vip',  'tips', '{"fr": "Spécial VIP",        "en": "Special VIP"}',         'crown',       10, null,  true),
  ('odds-50-vip',         'vip',  'tips', '{"fr": "Cotes +50 VIP",      "en": "+50 Odds VIP"}',        'badge-50',    20, 50.00, true),
  ('odds-10-vip',         'vip',  'tips', '{"fr": "Cotes +10 VIP",      "en": "+10 Odds VIP"}',        'badge-10',    30, 10.00, true),
  ('correct-score-vip',   'vip',  'tips', '{"fr": "Score exact VIP",    "en": "Correct Score VIP"}',   'scoreboard',  40, null,  true),
  ('htft-vip',            'vip',  'tips', '{"fr": "Mi-temps/Fin VIP",   "en": "HT/FT VIP"}',           'alarm',       50, null,  true),
  ('handicap-vip',        'vip',  'tips', '{"fr": "Handicap VIP",       "en": "Handicap VIP"}',        'gamepad',     60, null,  true),
  ('basketball-vip',      'vip',  'tips', '{"fr": "Basket VIP",         "en": "Basketball VIP"}',      'hoop',        70, null,  true),
  ('over-under-vip',      'vip',  'tips', '{"fr": "Over/Under VIP",     "en": "Over/Under VIP"}',      'bolt',        80, null,  true),
  -- O-07: a 9th VIP card is partly visible under Over/Under VIP; label unknown, kept inactive.
  ('vip-extra-1',         'vip',  'tips', '{"fr": "VIP (à confirmer)",  "en": "VIP (to be confirmed)"}', 'star',      90, null,  false);
