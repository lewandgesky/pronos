-- M2: tips lifecycle (§7.5), admin guard and audit (INV-06, INV-07, INV-14), scheduled publication
-- (§7.7). Business errors are raised with SQLSTATE P0001 and a stable code as message, mapped to
-- API errors by the admin BFF. Authorization errors use 42501.

-- Content version (cache invalidation key, §6.8) -----------------------------------------------
create function fn_bump_content_version() returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_version integer;
begin
  update public.settings
     set value = to_jsonb(((value #>> '{}')::integer) + 1)
   where key = 'content_version'
  returning (value #>> '{}')::integer into v_version;
  if v_version is null then
    raise exception 'content_version setting missing' using errcode = 'no_data_found';
  end if;
  return v_version;
end;
$$;

-- Ticket result (§7.5, T-08) --------------------------------------------------------------------
-- One lost leg -> lost; else all void -> void; else any pending -> pending; else won.
create function fn_ticket_result(p_tip uuid) returns result_status
language sql
stable
set search_path = ''
as $$
  select case
           when count(*) = 0 then 'pending'
           when bool_or(result = 'lost') then 'lost'
           when bool_and(result = 'void') then 'void'
           when bool_or(result = 'pending') then 'pending'
           else 'won'
         end::public.result_status
  from public.tip_legs
  where tip_id = p_tip
$$;

create function fn_tip_legs_derive_result() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_tip    uuid := coalesce(new.tip_id, old.tip_id);
  v_result public.result_status := public.fn_ticket_result(v_tip);
begin
  update public.tips set result = v_result where id = v_tip and result is distinct from v_result;
  return null;
end;
$$;

-- Immutability after publication (INV-06, T-07) -------------------------------------------------
create function fn_tips_guard_update() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'cancelled' then
    raise exception 'tip_immutable' using errcode = 'P0001';
  end if;
  if not (
       (old.status = 'draft'     and new.status in ('draft', 'scheduled', 'published'))
    or (old.status = 'scheduled' and new.status in ('scheduled', 'draft', 'published'))
    or (old.status = 'published' and new.status in ('published', 'cancelled'))
  ) then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  -- A published ticket only lets its analysis, result (settlement) and cancellation change.
  if old.status = 'published' and (
       new.id is distinct from old.id
    or new.section_slug is distinct from old.section_slug
    or new.publish_at is distinct from old.publish_at
    or new.published_at is distinct from old.published_at
    or new.confidence is distinct from old.confidence
    or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at
  ) then
    raise exception 'tip_immutable' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger tips_guard_update
  before update on tips
  for each row execute function fn_tips_guard_update();

create function fn_tips_guard_delete() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status <> 'draft' then
    raise exception 'only_drafts_deletable' using errcode = 'P0001';
  end if;
  return old;
end;
$$;

create trigger tips_guard_delete
  before delete on tips
  for each row execute function fn_tips_guard_delete();

create function fn_tip_legs_guard() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.tip_status;
begin
  if tg_op = 'UPDATE' and new.tip_id is distinct from old.tip_id then
    raise exception 'tip_immutable' using errcode = 'P0001';
  end if;
  select status into v_status from public.tips where id = coalesce(new.tip_id, old.tip_id);
  if v_status in ('published', 'cancelled') then
    if tg_op <> 'UPDATE' or v_status = 'cancelled' then
      raise exception 'tip_immutable' using errcode = 'P0001';
    end if;
    -- Settlement (result, final score) is the only change allowed on a published ticket.
    if (new.position, new.sport, new.competition, new.home, new.away, new.kickoff_at,
        new.market, new.pick, new.odds)
       is distinct from
       (old.position, old.sport, old.competition, old.home, old.away, old.kickoff_at,
        old.market, old.pick, old.odds) then
      raise exception 'tip_immutable' using errcode = 'P0001';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger tip_legs_guard
  before insert or update or delete on tip_legs
  for each row execute function fn_tip_legs_guard();

create trigger tip_legs_derive_result
  after insert or update of result or delete on tip_legs
  for each row execute function fn_tip_legs_derive_result();

-- Admin guard and audit (INV-07, INV-14) --------------------------------------------------------
-- MFA level comes from the admin BFF, which verifies the Supabase JWT (aal claim) in one central
-- guard; the role is read here from admin_users, the source of truth.
create function fn_admin_assert(p_actor uuid, p_aal text, p_roles text[]) returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_role text;
begin
  if p_aal is distinct from 'aal2' then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  select role into v_role from public.admin_users where user_id = p_actor;
  if v_role is null or not (v_role = any (p_roles)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return v_role;
end;
$$;

create function fn_admin_audit(
  p_actor uuid, p_action text, p_entity text, p_entity_id text,
  p_before jsonb, p_after jsonb, p_ip inet
) returns void
language sql
set search_path = ''
as $$
  insert into public.admin_audit_log (admin_id, action, entity, entity_id, before_data, after_data, ip)
  values (p_actor, p_action, p_entity, p_entity_id, p_before, p_after, p_ip)
$$;

create function fn_tip_snapshot(p_tip uuid) returns jsonb
language sql
stable
set search_path = ''
as $$
  select to_jsonb(t) || jsonb_build_object('legs', coalesce(
           (select jsonb_agg(to_jsonb(l) - 'tip_id' order by l.position)
              from public.tip_legs l where l.tip_id = t.id), '[]'::jsonb))
  from public.tips t
  where t.id = p_tip
$$;

-- Internal tip helpers (no authorization: only called by admin_* functions) --------------------
create function fn_tip_section_check(p_section text) returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_kind   text;
  v_active boolean;
begin
  select kind, active into v_kind, v_active from public.sections where slug = p_section;
  if v_kind is null or not v_active then
    raise exception 'section_not_found' using errcode = 'P0001';
  end if;
  if v_kind <> 'tips' then
    raise exception 'section_not_tips' using errcode = 'P0001';
  end if;
end;
$$;

create function fn_tip_insert_legs(p_tip uuid, p_legs jsonb) returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_legs is null or jsonb_typeof(p_legs) <> 'array' then
    raise exception 'invalid_legs' using errcode = 'P0001';
  end if;
  insert into public.tip_legs (tip_id, position, sport, competition, home, away, kickoff_at, market, pick, odds)
  select p_tip, x.ord::smallint, x.leg ->> 'sport', x.leg ->> 'competition', x.leg ->> 'home',
         x.leg ->> 'away', (x.leg ->> 'kickoff_at')::timestamptz, x.leg ->> 'market',
         x.leg ->> 'pick', (x.leg ->> 'odds')::numeric
  from jsonb_array_elements(p_legs) with ordinality as x(leg, ord);
end;
$$;

create function fn_tip_create(
  p_actor uuid, p_section text, p_confidence integer, p_analysis text, p_legs jsonb
) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.fn_tip_section_check(p_section);
  insert into public.tips (section_slug, confidence, analysis, created_by)
  values (p_section, p_confidence::smallint, nullif(btrim(p_analysis), ''), p_actor)
  returning id into v_id;
  perform public.fn_tip_insert_legs(v_id, p_legs);
  return v_id;
end;
$$;

-- Publication checks (§7.5). p_at = the moment the tip goes public.
create function fn_tip_publish_check(p_tip uuid, p_at timestamptz, p_force boolean, p_role text)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_kind  text;
  v_min   numeric;
  v_count integer;
  v_first timestamptz;
  v_total numeric;
begin
  select s.kind, s.min_total_odds into v_kind, v_min
  from public.tips t join public.sections s on s.slug = t.section_slug
  where t.id = p_tip;
  if v_kind is distinct from 'tips' then
    raise exception 'section_not_tips' using errcode = 'P0001';
  end if;

  select count(*), min(kickoff_at), exp(sum(ln(odds)))
    into v_count, v_first, v_total
  from public.tip_legs where tip_id = p_tip;
  if v_count = 0 then
    raise exception 'no_legs' using errcode = 'P0001';
  end if;
  if v_first < p_at + make_interval(mins => public.fn_setting_int('kickoff_buffer_minutes')) then
    raise exception 'kickoff_too_soon' using errcode = 'P0001';
  end if;

  -- O-11: blocking warning under the section threshold, forceable by the super admin only.
  if v_min is not null and v_total < v_min then
    if not coalesce(p_force, false) then
      raise exception 'odds_below_threshold' using errcode = 'P0001',
        detail = format('total_odds=%s min_total_odds=%s', round(v_total, 2), v_min);
    elsif p_role is distinct from 'super_admin' then
      raise exception 'force_requires_super_admin' using errcode = 'P0001';
    end if;
  end if;
end;
$$;

create function fn_tip_lock(p_tip uuid) returns public.tip_status
language plpgsql
set search_path = ''
as $$
declare
  v_status public.tip_status;
begin
  select status into v_status from public.tips where id = p_tip for update;
  if v_status is null then
    raise exception 'tip_not_found' using errcode = 'P0001';
  end if;
  return v_status;
end;
$$;

-- admin_* functions: assert role + MFA, act, audit, in one transaction ------------------------
create function admin_create_tip(
  p_actor uuid, p_aal text, p_ip inet,
  p_section text, p_confidence integer, p_analysis text, p_legs jsonb
) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin', 'editor']);
  v_id := public.fn_tip_create(p_actor, p_section, p_confidence, p_analysis, p_legs);
  perform public.fn_admin_audit(p_actor, 'tip.create', 'tip', v_id::text, null,
                                public.fn_tip_snapshot(v_id), p_ip);
  return v_id;
end;
$$;

create function admin_create_tips_bulk(p_actor uuid, p_aal text, p_ip inet, p_tips jsonb)
returns uuid[]
language plpgsql
set search_path = ''
as $$
declare
  v_ids  uuid[] := '{}';
  v_id   uuid;
  v_tip  jsonb;
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin', 'editor']);
  if p_tips is null or jsonb_typeof(p_tips) <> 'array' or jsonb_array_length(p_tips) = 0 then
    raise exception 'invalid_batch' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_tips) > 50 then
    raise exception 'batch_too_large' using errcode = 'P0001';
  end if;
  for v_tip in select value from jsonb_array_elements(p_tips) loop
    v_id := public.fn_tip_create(p_actor, v_tip ->> 'section', (v_tip ->> 'confidence')::integer,
                                 v_tip ->> 'analysis', v_tip -> 'legs');
    perform public.fn_admin_audit(p_actor, 'tip.create_bulk', 'tip', v_id::text, null,
                                  public.fn_tip_snapshot(v_id), p_ip);
    v_ids := v_ids || v_id;
  end loop;
  return v_ids;
end;
$$;

create function admin_update_draft_tip(
  p_actor uuid, p_aal text, p_ip inet, p_tip uuid,
  p_section text, p_confidence integer, p_analysis text, p_legs jsonb
) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_role   text;
  v_status public.tip_status;
  v_before jsonb;
begin
  v_role := public.fn_admin_assert(p_actor, p_aal, array['super_admin', 'editor']);
  v_status := public.fn_tip_lock(p_tip);
  if v_status not in ('draft', 'scheduled') then
    raise exception 'not_editable' using errcode = 'P0001';
  end if;
  v_before := public.fn_tip_snapshot(p_tip);
  perform public.fn_tip_section_check(p_section);
  update public.tips
     set section_slug = p_section,
         confidence = p_confidence::smallint,
         analysis = nullif(btrim(p_analysis), '')
   where id = p_tip;
  delete from public.tip_legs where tip_id = p_tip;
  perform public.fn_tip_insert_legs(p_tip, p_legs);
  -- A scheduled tip must still pass the publication checks at its scheduled time.
  if v_status = 'scheduled' then
    perform public.fn_tip_publish_check(
      p_tip, (select publish_at from public.tips where id = p_tip), false, v_role);
  end if;
  perform public.fn_admin_audit(p_actor, 'tip.update_draft', 'tip', p_tip::text, v_before,
                                public.fn_tip_snapshot(p_tip), p_ip);
end;
$$;

create function admin_delete_draft_tip(p_actor uuid, p_aal text, p_ip inet, p_tip uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_before jsonb;
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin', 'editor']);
  if public.fn_tip_lock(p_tip) <> 'draft' then
    raise exception 'only_drafts_deletable' using errcode = 'P0001';
  end if;
  v_before := public.fn_tip_snapshot(p_tip);
  delete from public.tip_legs where tip_id = p_tip;
  delete from public.tips where id = p_tip;
  perform public.fn_admin_audit(p_actor, 'tip.delete_draft', 'tip', p_tip::text, v_before, null, p_ip);
end;
$$;

create function admin_duplicate_tip(p_actor uuid, p_aal text, p_ip inet, p_tip uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_source jsonb;
  v_id     uuid;
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin', 'editor']);
  v_source := public.fn_tip_snapshot(p_tip);
  if v_source is null then
    raise exception 'tip_not_found' using errcode = 'P0001';
  end if;
  v_id := public.fn_tip_create(p_actor, v_source ->> 'section_slug',
                               (v_source ->> 'confidence')::integer, v_source ->> 'analysis',
                               v_source -> 'legs');
  perform public.fn_admin_audit(p_actor, 'tip.duplicate', 'tip', v_id::text, null,
    public.fn_tip_snapshot(v_id) || jsonb_build_object('source_id', p_tip), p_ip);
  return v_id;
end;
$$;

create function admin_schedule_tip(
  p_actor uuid, p_aal text, p_ip inet, p_tip uuid, p_publish_at timestamptz, p_force boolean
) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_role   text;
  v_before jsonb;
begin
  v_role := public.fn_admin_assert(p_actor, p_aal, array['super_admin', 'editor']);
  if public.fn_tip_lock(p_tip) not in ('draft', 'scheduled') then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  if p_publish_at is null or p_publish_at <= now() then
    raise exception 'publish_at_in_past' using errcode = 'P0001';
  end if;
  perform public.fn_tip_publish_check(p_tip, p_publish_at, p_force, v_role);
  v_before := public.fn_tip_snapshot(p_tip);
  update public.tips set status = 'scheduled', publish_at = p_publish_at where id = p_tip;
  perform public.fn_admin_audit(p_actor, 'tip.schedule', 'tip', p_tip::text, v_before,
    public.fn_tip_snapshot(p_tip) || jsonb_build_object('forced', coalesce(p_force, false)), p_ip);
end;
$$;

create function admin_unschedule_tip(p_actor uuid, p_aal text, p_ip inet, p_tip uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_before jsonb;
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin', 'editor']);
  if public.fn_tip_lock(p_tip) <> 'scheduled' then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  v_before := public.fn_tip_snapshot(p_tip);
  update public.tips set status = 'draft', publish_at = null where id = p_tip;
  perform public.fn_admin_audit(p_actor, 'tip.unschedule', 'tip', p_tip::text, v_before,
                                public.fn_tip_snapshot(p_tip), p_ip);
end;
$$;

create function admin_publish_tip(
  p_actor uuid, p_aal text, p_ip inet, p_tip uuid, p_force boolean
) returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_role    text;
  v_before  jsonb;
  v_version integer;
begin
  v_role := public.fn_admin_assert(p_actor, p_aal, array['super_admin', 'editor']);
  if public.fn_tip_lock(p_tip) not in ('draft', 'scheduled') then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  perform public.fn_tip_publish_check(p_tip, now(), p_force, v_role);
  v_before := public.fn_tip_snapshot(p_tip);
  update public.tips
     set status = 'published', published_at = now(), publish_at = now()
   where id = p_tip;
  v_version := public.fn_bump_content_version();
  perform public.fn_admin_audit(p_actor, 'tip.publish', 'tip', p_tip::text, v_before,
    public.fn_tip_snapshot(p_tip) || jsonb_build_object('forced', coalesce(p_force, false)), p_ip);
  return v_version;
end;
$$;

create function admin_update_tip_analysis(
  p_actor uuid, p_aal text, p_ip inet, p_tip uuid, p_analysis text
) returns void
language plpgsql
set search_path = ''
as $$
declare
  v_status public.tip_status;
  v_before text;
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin', 'editor']);
  v_status := public.fn_tip_lock(p_tip);
  select analysis into v_before from public.tips where id = p_tip;
  update public.tips set analysis = nullif(btrim(p_analysis), '') where id = p_tip;
  if v_status = 'published' then
    perform public.fn_bump_content_version();
  end if;
  perform public.fn_admin_audit(p_actor, 'tip.update_analysis', 'tip', p_tip::text,
    jsonb_build_object('analysis', v_before),
    jsonb_build_object('analysis', nullif(btrim(p_analysis), '')), p_ip);
end;
$$;

create function admin_cancel_tip(p_actor uuid, p_aal text, p_ip inet, p_tip uuid, p_reason text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_before jsonb;
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin', 'editor']);
  if coalesce(length(btrim(p_reason)), 0) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if public.fn_tip_lock(p_tip) <> 'published' then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;
  v_before := public.fn_tip_snapshot(p_tip);
  update public.tips set status = 'cancelled', cancelled_reason = btrim(p_reason) where id = p_tip;
  perform public.fn_bump_content_version();
  perform public.fn_admin_audit(p_actor, 'tip.cancel', 'tip', p_tip::text, v_before,
                                public.fn_tip_snapshot(p_tip), p_ip);
end;
$$;

-- Scheduled publication job (§7.7, T-18), run every minute by pg_cron --------------------------
-- Odds thresholds were checked when scheduling; the kickoff buffer is re-checked now. A tip that
-- no longer passes goes back to draft, with an audit row, instead of being published.
create function fn_publish_scheduled() returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_system constant uuid := '00000000-0000-0000-0000-000000000000';
  v_tip    uuid;
  v_count  integer := 0;
begin
  for v_tip in
    select id from public.tips
    where status = 'scheduled' and publish_at <= now()
    order by publish_at
    for update skip locked
  loop
    begin
      perform public.fn_tip_publish_check(v_tip, now(), true, 'super_admin');
      update public.tips set status = 'published', published_at = now() where id = v_tip;
      perform public.fn_admin_audit(v_system, 'tip.publish_scheduled', 'tip', v_tip::text, null,
                                    public.fn_tip_snapshot(v_tip), null);
      v_count := v_count + 1;
    exception when sqlstate 'P0001' then
      update public.tips set status = 'draft', publish_at = null where id = v_tip;
      perform public.fn_admin_audit(v_system, 'tip.publish_scheduled_failed', 'tip', v_tip::text,
                                    null, jsonb_build_object('error', sqlerrm), null);
    end;
  end loop;
  if v_count > 0 then
    perform public.fn_bump_content_version();
  end if;
  return v_count;
end;
$$;

-- Admin login lockout (§10: 5 failures) reads the current window without incrementing it.
create function rate_limit_count(p_key text, p_window interval) returns integer
language plpgsql
stable
set search_path = ''
as $$
declare
  v_seconds double precision := extract(epoch from p_window);
  v_hits    integer;
begin
  if v_seconds <= 0 then
    raise exception 'rate_limit_count: window must be positive' using errcode = 'invalid_parameter_value';
  end if;
  select hits into v_hits from public.rate_limits
  where key = p_key
    and window_start = to_timestamp(floor(extract(epoch from now()) / v_seconds) * v_seconds);
  return coalesce(v_hits, 0);
end;
$$;

-- Privileges: nothing for PUBLIC, anon, authenticated (INV-08); the server role only.
revoke all on all functions in schema public from public, anon, authenticated;

do $$
declare
  v_fn regprocedure;
begin
  for v_fn in
    select p.oid::regprocedure
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and (p.proname like 'admin\_%' escape '\'
           or p.proname in ('fn_publish_scheduled', 'rate_limit_count', 'rate_limit_hit',
                            'fn_setting_int'))
  loop
    execute format('grant execute on function %s to service_role', v_fn);
  end loop;
end;
$$;
