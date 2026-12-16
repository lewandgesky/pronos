-- M8 (§7.7, §13): reconcile-payments, cleanup and the operational health metrics behind the
-- alerts. No function here returns a phone number or a hash (INV-03).

-- reconcile-payments: orders whose Fapshi transaction is known but that are still pending, or
-- that expired while the payer may have approved late (Fapshi never retries its webhook, Q-44).
-- The Edge Function re-reads each one at Fapshi and settles it through fn_confirm_payment.
create function fn_reconcile_candidates(p_limit integer default 50)
returns table (order_id uuid, provider_ref text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.order_id, p.provider_ref
    from public.payments p
   where p.status in ('pending', 'expired')
     and p.provider_ref is not null
     and p.created_at < now() - interval '10 minutes'
     and p.created_at > now() - interval '7 days'
   order by p.created_at
   limit greatest(1, least(coalesce(p_limit, 50), 200))
$$;

-- cleanup (weekly, Q-51): revoked device sessions after 30 days, processed webhook events after
-- 90 days, then purely technical rows (rate-limit windows after 1 day, recovery challenges
-- 30 days after expiry). Payments, subscriptions and commissions are never purged.
create function fn_cleanup() returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sessions  integer;
  v_events    integer;
  v_limits    integer;
  v_challenges integer;
begin
  delete from public.device_sessions where revoked_at < now() - interval '30 days';
  get diagnostics v_sessions = row_count;
  delete from public.webhook_events where processed_at < now() - interval '90 days';
  get diagnostics v_events = row_count;
  delete from public.rate_limits where window_start < now() - interval '1 day';
  get diagnostics v_limits = row_count;
  delete from public.recovery_challenges where expires_at < now() - interval '30 days';
  get diagnostics v_challenges = row_count;
  return jsonb_build_object('sessions', v_sessions, 'webhookEvents', v_events,
                            'rateLimits', v_limits, 'recoveryChallenges', v_challenges);
end $$;

-- Health metrics read every 15 minutes by the alerting job (Q-50) through the web BFF. Counts
-- only. Thresholds are applied in apps/web/src/server/ops/health.ts (unit-tested).
create function fn_ops_health() returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    -- expire-pending-payments should have expired these: the cron job is stuck.
    'pendingStale', (select count(*) from public.payments
                      where status = 'pending'
                        and created_at < now() - make_interval(
                              mins => public.fn_setting_int('pending_payment_ttl_minutes') + 30)),
    -- Fapshi did not accept the direct pay (unreachable, keys, direct pay disabled...).
    'pendingWithoutRef', (select count(*) from public.payments
                           where status = 'pending' and provider_ref is null
                             and created_at < now() - interval '10 minutes'
                             and created_at > now() - interval '24 hours'),
    'webhookErrors24h', (select count(*) from public.webhook_events
                          where error is not null and received_at > now() - interval '24 hours'),
    'webhookUnprocessed', (select count(*) from public.webhook_events
                            where processed_at is null
                              and received_at < now() - interval '10 minutes'),
    'anomalies24h', (select count(*) from public.payment_anomalies
                      where created_at > now() - interval '24 hours'),
    'confirmed24h', (select count(*) from public.payments
                      where status = 'confirmed' and created_at > now() - interval '24 hours'),
    'failed24h', (select count(*) from public.payments
                   where status = 'failed' and created_at > now() - interval '24 hours'),
    'expired24h', (select count(*) from public.payments
                    where status = 'expired' and created_at > now() - interval '24 hours')
  )
$$;

revoke all on function fn_reconcile_candidates(integer), fn_cleanup(), fn_ops_health()
  from public, anon, authenticated;
grant execute on function fn_reconcile_candidates(integer), fn_cleanup(), fn_ops_health()
  to service_role;
