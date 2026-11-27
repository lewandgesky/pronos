-- M1: the hub cards come from the `sections` table (ADR-09), seeded from blueprint §2.
begin;
create extension if not exists pgtap with schema extensions;

select plan(8);

select results_eq(
  $$ select slug from public.sections where tier = 'free' and active order by sort_order $$,
  $$ values ('favorite-tips'), ('football-tips'), ('favorite-combo-tips'), ('odds-20-tips'),
            ('basketball-tips'), ('over-under-tips'), ('single-match'), ('track-record'),
            ('privacy-policy') $$,
  'the 8 Free cards of the reference capture, plus the track record card of M6 before Privacy'
);

select results_eq(
  $$ select slug from public.sections where tier = 'vip' and active order by sort_order $$,
  $$ values ('special-vip'), ('odds-50-vip'), ('odds-10-vip'), ('correct-score-vip'),
            ('htft-vip'), ('handicap-vip'), ('basketball-vip'), ('over-under-vip') $$,
  'the 8 VIP cards, in the order of the reference capture'
);

select results_eq(
  $$ select tier::text, active from public.sections where slug = 'vip-extra-1' $$,
  $$ values ('vip', false) $$,
  'vip-extra-1 exists and is inactive (O-07)'
);

select results_eq(
  $$ select slug from public.sections where kind = 'page' order by slug $$,
  $$ values ('privacy-policy'), ('track-record') $$,
  'the pages: privacy-policy and the track record (M6)'
);

select results_eq(
  $$ select slug, min_total_odds from public.sections
     where min_total_odds is not null order by slug $$,
  $$ values ('odds-10-vip', 10.00::numeric), ('odds-20-tips', 20.00::numeric),
            ('odds-50-vip', 50.00::numeric) $$,
  'odds thresholds: +20, +10, +50'
);

select is_empty(
  $$ select slug from public.sections
     where coalesce(title ->> 'fr', '') = '' or coalesce(title ->> 'en', '') = '' $$,
  'every section has a French and an English title'
);

select is_empty(
  $$ select slug from public.sections where icon !~ '^[a-z0-9-]+$' $$,
  'every icon is a key of the packages/ui icon set'
);

select is(
  (select count(*)::int from public.sections),
  18,
  '18 sections in total (9 Free, 8 VIP, 1 inactive VIP)'
);

select * from finish();
rollback;
