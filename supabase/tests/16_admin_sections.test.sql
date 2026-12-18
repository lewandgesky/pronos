-- Admin: sections (super_admin, audited). Create, update and delete hub sections from the admin.
-- Safety rules: the slug never changes (tips point to it); the tier of a section that already has
-- tips never changes (a VIP tip must never become free, INV-02); a section with tips cannot be
-- deleted (it is hidden instead); the two built-in pages (privacy, track record) can be edited but
-- not deleted, and new sections are always tip sections.
begin;
create extension if not exists pgtap with schema extensions;

select plan(28);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000001', 'super@test.local'),
  ('00000000-0000-4000-a000-000000000002', 'editor@test.local');
insert into public.admin_users (user_id, role) values
  ('00000000-0000-4000-a000-000000000001', 'super_admin'),
  ('00000000-0000-4000-a000-000000000002', 'editor');

create function pg_temp.sec(p jsonb) returns jsonb language sql as $$
  select jsonb_build_object('tier', 'vip', 'title_fr', 'Buteurs VIP', 'title_en', 'Scorers VIP',
                            'icon', 'football', 'sort_order', 95, 'min_total_odds', null,
                            'active', true) || p
$$;
create temp table v (k text primary key, n bigint);
insert into v select 'version', (value #>> '{}')::bigint from public.settings where key = 'content_version';

-- Create -------------------------------------------------------------------------------------
select is(
  public.admin_create_section('00000000-0000-4000-a000-000000000001', 'aal2', null,
    pg_temp.sec('{"slug": "scorers-vip"}')),
  'scorers-vip', 'a super admin creates a section');
select results_eq(
  $$ select tier::text, kind, title ->> 'fr', title ->> 'en', icon, sort_order, active
       from public.sections where slug = 'scorers-vip' $$,
  $$ values ('vip', 'tips', 'Buteurs VIP', 'Scorers VIP', 'football', 95, true) $$,
  'the new section is stored as a tip section');
select is((select count(*)::int from public.admin_audit_log where action = 'section.create' and entity_id = 'scorers-vip'),
  1, 'the creation is audited');
select ok((select (value #>> '{}')::bigint from public.settings where key = 'content_version')
          > (select n from v where k = 'version'), 'the content version is bumped (public cache refreshed)');
select throws_ok($$ select public.admin_create_section('00000000-0000-4000-a000-000000000001', 'aal2', null,
  pg_temp.sec('{"slug": "scorers-vip"}')) $$, 'P0001', 'slug_taken', 'a slug is unique');
select throws_ok($$ select public.admin_create_section('00000000-0000-4000-a000-000000000001', 'aal2', null,
  pg_temp.sec('{"slug": "Bad Slug"}')) $$, 'P0001', 'invalid_slug', 'the slug format is checked');
select throws_ok($$ select public.admin_create_section('00000000-0000-4000-a000-000000000001', 'aal2', null,
  pg_temp.sec('{"slug": "no-title", "title_fr": " "}')) $$, 'P0001', 'title_required', 'both titles are required');
select throws_ok($$ select public.admin_create_section('00000000-0000-4000-a000-000000000001', 'aal2', null,
  pg_temp.sec('{"slug": "bad-icon", "icon": "<script>"}')) $$, 'P0001', 'invalid_icon', 'the icon key is checked');
select throws_ok($$ select public.admin_create_section('00000000-0000-4000-a000-000000000001', 'aal2', null,
  pg_temp.sec('{"slug": "bad-tier", "tier": "gold"}')) $$, 'P0001', 'invalid_tier', 'the tier is free or vip');
select throws_ok($$ select public.admin_create_section('00000000-0000-4000-a000-000000000001', 'aal2', null,
  pg_temp.sec('{"slug": "bad-odds", "min_total_odds": 0.5}')) $$, 'P0001', 'invalid_min_odds', 'a minimum odds is above 1');
select throws_ok($$ select public.admin_create_section('00000000-0000-4000-a000-000000000002', 'aal2', null,
  pg_temp.sec('{"slug": "by-editor"}')) $$, '42501', 'forbidden', 'an editor cannot manage sections');
select throws_ok($$ select public.admin_create_section('00000000-0000-4000-a000-000000000001', 'aal1', null,
  pg_temp.sec('{"slug": "no-mfa"}')) $$, '42501', 'mfa_required', 'MFA is required');

-- Update -------------------------------------------------------------------------------------
select lives_ok($$ select public.admin_update_section('00000000-0000-4000-a000-000000000001', 'aal2', null,
  'scorers-vip', pg_temp.sec('{"title_fr": "Buteurs", "icon": "target", "sort_order": 5, "min_total_odds": 3, "tier": "free"}')) $$,
  'a section without tips can be edited, tier included');
select results_eq(
  $$ select tier::text, title ->> 'fr', icon, sort_order, min_total_odds from public.sections where slug = 'scorers-vip' $$,
  $$ values ('free', 'Buteurs', 'target', 5, 3.00::numeric) $$, 'the changes are stored');
select ok(exists (select 1 from public.admin_audit_log where action = 'section.update' and entity_id = 'scorers-vip'
                  and before_data -> 'title' ->> 'fr' = 'Buteurs VIP' and after_data -> 'title' ->> 'fr' = 'Buteurs'),
  'the update is audited with before and after');
select throws_ok($$ select public.admin_update_section('00000000-0000-4000-a000-000000000001', 'aal2', null,
  'nope', pg_temp.sec('{}')) $$, 'P0001', 'section_not_found', 'unknown section');

-- A section with tips: tier frozen, delete refused, hide allowed.
insert into public.tips (section_slug, status, created_by) values ('special-vip', 'draft', '00000000-0000-4000-a000-000000000001');
select throws_ok($$ select public.admin_update_section('00000000-0000-4000-a000-000000000001', 'aal2', null,
  'special-vip', pg_temp.sec('{"tier": "free", "title_fr": "Spécial", "title_en": "Special"}')) $$,
  'P0001', 'tier_locked', 'a VIP section with tips never becomes free (INV-02)');
select lives_ok($$ select public.admin_update_section('00000000-0000-4000-a000-000000000001', 'aal2', null,
  'special-vip', pg_temp.sec('{"title_fr": "Spécial VIP", "title_en": "Special VIP", "icon": "crown", "sort_order": 10, "active": false}')) $$,
  'a section with tips can be renamed and hidden');
select is((select active from public.sections where slug = 'special-vip'), false, 'the section is hidden');
select throws_ok($$ select public.admin_delete_section('00000000-0000-4000-a000-000000000001', 'aal2', null, 'special-vip') $$,
  'P0001', 'section_has_tips', 'a section with tips cannot be deleted');

-- Built-in pages: editable, not deletable, kind kept.
select lives_ok($$ select public.admin_update_section('00000000-0000-4000-a000-000000000001', 'aal2', null,
  'privacy-policy', jsonb_build_object('tier', 'free', 'title_fr', 'Vie privée', 'title_en', 'Privacy',
    'icon', 'shield-info', 'sort_order', 99, 'min_total_odds', null, 'active', true)) $$,
  'a built-in page can be renamed');
select is((select kind from public.sections where slug = 'privacy-policy'), 'page', 'its kind is kept');
select throws_ok($$ select public.admin_update_section('00000000-0000-4000-a000-000000000001', 'aal2', null,
  'track-record', pg_temp.sec('{"title_fr": "R", "title_en": "R"}')) $$,
  'P0001', 'page_is_free', 'a built-in page stays free');
select throws_ok($$ select public.admin_delete_section('00000000-0000-4000-a000-000000000001', 'aal2', null, 'privacy-policy') $$,
  'P0001', 'builtin_section', 'a built-in page cannot be deleted');

-- Delete -------------------------------------------------------------------------------------
select lives_ok($$ select public.admin_delete_section('00000000-0000-4000-a000-000000000001', 'aal2', null, 'scorers-vip') $$,
  'a section without tips is deleted');
select is((select count(*)::int from public.sections where slug = 'scorers-vip'), 0, 'it is gone');
select ok(exists (select 1 from public.admin_audit_log where action = 'section.delete' and entity_id = 'scorers-vip'
                  and before_data ->> 'slug' = 'scorers-vip' and after_data is null), 'the deletion is audited');

-- Read: every section, inactive ones and pages included.
select ok((select count(*) from public.fn_admin_list_sections('00000000-0000-4000-a000-000000000001', 'aal2'))
          = (select count(*) from public.sections), 'the admin list shows every section');

select * from finish();
rollback;
