-- M6: settlement of matches (§7.5), corrections with reason and audit, public track record
-- computed by the database (§6.8, §8.1 GET /api/track-record). The ticket result itself is still
-- derived by the trigger of M2 (fn_tip_legs_derive_result, T-08); only legs are settled here.

-- §7.5 "Règlement" -------------------------------------------------------------------------------
-- Settles one match of a published ticket after its kickoff: won, lost or void, with an optional
-- score "home-away". A match already settled can be corrected only with a reason (3+ characters);
-- the audit action is then tip.correct_result. Teams, picks, odds and kickoff never change (INV-06).
create function admin_settle_leg(
  p_actor uuid, p_aal text, p_ip inet, p_tip uuid, p_position smallint,
  p_result public.result_status, p_final_score text, p_reason text
) returns public.result_status
language plpgsql
set search_path = ''
as $$
declare
  v_status public.tip_status;
  v_leg    public.tip_legs%rowtype;
  v_score  text := nullif(btrim(p_final_score), '');
  v_reason text := nullif(btrim(p_reason), '');
  v_before jsonb;
  v_ticket public.result_status;
  v_action text;
begin
  perform public.fn_admin_assert(p_actor, p_aal, array['super_admin', 'editor']);

  select status into v_status from public.tips where id = p_tip for update;
  if v_status is distinct from 'published' then
    raise exception 'not_settleable' using errcode = 'P0001';
  end if;
  select * into v_leg from public.tip_legs where tip_id = p_tip and position = p_position for update;
  if not found then
    raise exception 'leg_not_found' using errcode = 'P0001';
  end if;
  if v_leg.kickoff_at > now() then
    raise exception 'kickoff_not_passed' using errcode = 'P0001';
  end if;
  if p_result is null or p_result = 'pending' then
    raise exception 'invalid_result' using errcode = 'P0001';
  end if;
  if v_score is not null and v_score !~ '^[0-9]{1,3}-[0-9]{1,3}$' then
    raise exception 'invalid_score' using errcode = 'P0001';
  end if;

  if v_leg.result = 'pending' then
    v_action := 'tip.settle_leg';
  else
    if v_reason is null or length(v_reason) < 3 then
      raise exception 'reason_required' using errcode = 'P0001';
    end if;
    v_action := 'tip.correct_result';
  end if;

  v_before := jsonb_build_object(
    'leg', jsonb_build_object('position', v_leg.position, 'result', v_leg.result, 'final_score', v_leg.final_score),
    'ticket_result', (select result from public.tips where id = p_tip));

  update public.tip_legs
     set result = p_result, final_score = v_score
   where id = v_leg.id;
  -- The trigger has recomputed the ticket result (T-08).
  select result into v_ticket from public.tips where id = p_tip;

  -- Results are shown on public cards and in the track record: invalidate the caches at once.
  perform public.fn_bump_content_version();

  perform public.fn_admin_audit(p_actor, v_action, 'tip', p_tip::text, v_before,
    jsonb_build_object(
      'leg', jsonb_build_object('position', v_leg.position, 'result', p_result, 'final_score', v_score),
      'ticket_result', v_ticket)
    || case when v_action = 'tip.correct_result' then jsonb_build_object('reason', v_reason) else '{}'::jsonb end,
    p_ip);
  return v_ticket;
end;
$$;

-- §6.8 track record, §8.1 GET /api/track-record -------------------------------------------------
-- Rates over settled published tickets (won / (won + lost)), void and pending excluded, rounded
-- to one decimal; null when nothing is settled. Recent results carry no team, pick or analysis,
-- so past VIP content never reaches this public answer (INV-02).
create function fn_track_record() returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with tr as (select * from public.track_record),
  recent as (
    select t.published_at, t.section_slug, t.result,
           (select count(*) from public.tip_legs l where l.tip_id = t.id) as legs,
           (select round(exp(sum(ln(l.odds))), 3) from public.tip_legs l where l.tip_id = t.id) as total_odds
    from public.tips t
    where t.status = 'published' and t.result in ('won', 'lost', 'void')
    order by t.published_at desc
    limit 20
  )
  select jsonb_build_object(
    'd7',  jsonb_build_object('settled', tr.settled_7d,  'won', tr.won_7d,
                              'rate', round(100.0 * tr.won_7d  / nullif(tr.settled_7d, 0), 1)),
    'd30', jsonb_build_object('settled', tr.settled_30d, 'won', tr.won_30d,
                              'rate', round(100.0 * tr.won_30d / nullif(tr.settled_30d, 0), 1)),
    'all', jsonb_build_object('settled', tr.settled_all, 'won', tr.won_all,
                              'rate', round(100.0 * tr.won_all / nullif(tr.settled_all, 0), 1)),
    'recent', coalesce((select jsonb_agg(jsonb_build_object(
                          'publishedAt', r.published_at, 'section', r.section_slug,
                          'result', r.result, 'legs', r.legs, 'totalOdds', r.total_odds)
                        order by r.published_at desc) from recent r), '[]'::jsonb))
  from tr
$$;

-- Free hub card for the track record (M6: "section gratuite d'historique et de taux de réussite").
-- kind = 'page': the web app renders the track record for this slug.
insert into sections (slug, tier, kind, title, icon, sort_order, min_total_odds, active) values
  ('track-record',        'free', 'page', '{"fr": "Nos résultats",      "en": "Our Results"}',         'trophy',      75, null,  true);

-- Privileges: server role only (INV-08).
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function
  admin_settle_leg(uuid, text, inet, uuid, smallint, public.result_status, text, text),
  fn_track_record()
to service_role;
