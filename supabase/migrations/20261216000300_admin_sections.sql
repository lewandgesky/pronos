-- Admin: manage the hub sections (super_admin, §8.3 module "sections"), audited (INV-07) and
-- bumping content_version so the public hub refreshes at once.
-- Safety rules:
--   * the slug never changes (tips reference it);
--   * the tier of a section that has tips never changes: a VIP tip must never become free (INV-02);
--   * a section with tips is never deleted (tips are history, INV-06): it is hidden instead;
--   * the built-in pages (kind 'page': privacy, track record) are rendered by code: they can be
--     renamed, reordered or hidden, but stay free pages and cannot be deleted;
--   * new sections are always tip sections.
-- The icon is a key of the SVG icon set (packages/ui); the admin offers the list, the database
-- only checks the format (an unknown key renders the default star).

create function fn_section_snapshot(p_slug text) returns jsonb
language sql
stable
set search_path = ''
as $$
  select to_jsonb(s) from public.sections s where s.slug = p_slug
$$;

-- Validates the editable fields of p_data; raises a stable P0001 code.
create function fn_section_check(p_data jsonb) returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_odds numeric;
begin
  if coalesce(p_data ->> 'tier', '') not in ('free', 'vip') then
    raise exception 'invalid_tier' using errcode = 'P0001';
  end if;
  if nullif(btrim(p_data ->> 'title_fr'), '') is null or nullif(btrim(p_data ->> 'title_en'), '') is null
     or length(btrim(p_data ->> 'title_fr')) > 40 or length(btrim(p_data ->> 'title_en')) > 40 then
    raise exception 'title_required' using errcode = 'P0001';
  end if;
  if coalesce(p_data ->> 'icon', '') !~ '^[a-z0-9-]{1,40}$' then
    raise exception 'invalid_icon' using errcode = 'P0001';
  end if;
  if coalesce(p_data ->> 'sort_order', '') !~ '^-?[0-9]{1,6}$' then
    raise exception 'invalid_sort_order' using errcode = 'P0001';
  end if;
  if p_data ->> 'min_total_odds' is not null then
    v_odds := (p_data ->> 'min_total_odds')::numeric;
    if v_odds <= 1 or v_odds > 10000 then
      raise exception 'invalid_min_odds' using errcode = 'P0001';
    end if;
  end if;
end;
$$;

create function admin_create_section(p_actor uuid, p_aal text, p_ip inet, p_data jsonb) returns text
language plpgsql
set search_path = ''
as $$
declare
  v_slug text := lower(btrim(p_data ->> 'slug'));
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin']);
  if v_slug is null or v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(v_slug) > 64 then
    raise exception 'invalid_slug' using errcode = 'P0001';
  end if;
  perform public.fn_section_check(p_data);
  if exists (select 1 from public.sections where slug = v_slug) then
    raise exception 'slug_taken' using errcode = 'P0001';
  end if;

  insert into public.sections (slug, tier, kind, title, icon, sort_order, min_total_odds, active)
  values (v_slug, (p_data ->> 'tier')::public.tier, 'tips',
          jsonb_build_object('fr', btrim(p_data ->> 'title_fr'), 'en', btrim(p_data ->> 'title_en')),
          p_data ->> 'icon', (p_data ->> 'sort_order')::integer,
          (p_data ->> 'min_total_odds')::numeric, coalesce((p_data ->> 'active')::boolean, true));

  perform public.fn_admin_audit(p_actor, 'section.create', 'section', v_slug, null,
                                public.fn_section_snapshot(v_slug), p_ip);
  perform public.fn_bump_content_version();
  return v_slug;
end;
$$;

create function admin_update_section(p_actor uuid, p_aal text, p_ip inet, p_slug text, p_data jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_s      public.sections%rowtype;
  v_before jsonb;
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin']);
  select * into v_s from public.sections where slug = p_slug for update;
  if not found then
    raise exception 'section_not_found' using errcode = 'P0001';
  end if;
  perform public.fn_section_check(p_data);
  if v_s.kind = 'page' and p_data ->> 'tier' <> 'free' then
    raise exception 'page_is_free' using errcode = 'P0001';
  end if;
  if (p_data ->> 'tier') <> v_s.tier::text
     and exists (select 1 from public.tips where section_slug = p_slug) then
    raise exception 'tier_locked' using errcode = 'P0001';
  end if;
  v_before := public.fn_section_snapshot(p_slug);

  update public.sections set
    tier           = (p_data ->> 'tier')::public.tier,
    title          = jsonb_build_object('fr', btrim(p_data ->> 'title_fr'), 'en', btrim(p_data ->> 'title_en')),
    icon           = p_data ->> 'icon',
    sort_order     = (p_data ->> 'sort_order')::integer,
    min_total_odds = case when kind = 'tips' then (p_data ->> 'min_total_odds')::numeric end,
    active         = coalesce((p_data ->> 'active')::boolean, active)
  where slug = p_slug;

  perform public.fn_admin_audit(p_actor, 'section.update', 'section', p_slug, v_before,
                                public.fn_section_snapshot(p_slug), p_ip);
  perform public.fn_bump_content_version();
end;
$$;

create function admin_delete_section(p_actor uuid, p_aal text, p_ip inet, p_slug text) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_s      public.sections%rowtype;
  v_before jsonb;
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin']);
  select * into v_s from public.sections where slug = p_slug for update;
  if not found then
    raise exception 'section_not_found' using errcode = 'P0001';
  end if;
  if v_s.kind = 'page' then
    raise exception 'builtin_section' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.tips where section_slug = p_slug) then
    raise exception 'section_has_tips' using errcode = 'P0001';
  end if;
  v_before := public.fn_section_snapshot(p_slug);
  delete from public.sections where slug = p_slug;
  perform public.fn_admin_audit(p_actor, 'section.delete', 'section', p_slug, v_before, null, p_ip);
  perform public.fn_bump_content_version();
end;
$$;

-- Every section (inactive and pages included) with its number of tips, for the admin page.
create function fn_admin_list_sections(p_actor uuid, p_aal text)
returns table (slug text, tier text, kind text, title_fr text, title_en text, icon text,
               sort_order integer, min_total_odds numeric, active boolean, tip_count bigint)
language plpgsql
stable
set search_path = ''
as $$
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin']);
  return query
  select s.slug, s.tier::text, s.kind, s.title ->> 'fr', s.title ->> 'en', s.icon, s.sort_order,
         s.min_total_odds, s.active,
         (select count(*) from public.tips t where t.section_slug = s.slug)
    from public.sections s
   order by s.tier, s.sort_order, s.slug;
end;
$$;

-- Privileges: server role only (INV-08).
revoke all on function
  fn_section_snapshot(text),
  fn_section_check(jsonb),
  admin_create_section(uuid, text, inet, jsonb),
  admin_update_section(uuid, text, inet, text, jsonb),
  admin_delete_section(uuid, text, inet, text),
  fn_admin_list_sections(uuid, text)
from public, anon, authenticated;
grant execute on function
  admin_create_section(uuid, text, inet, jsonb),
  admin_update_section(uuid, text, inet, text, jsonb),
  admin_delete_section(uuid, text, inet, text),
  fn_admin_list_sections(uuid, text)
to service_role;
