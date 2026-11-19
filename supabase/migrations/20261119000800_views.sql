-- §6.8 Views. security_invoker so they never bypass RLS of the underlying tables.

-- Per referral code: active referrals, revenue generated since the referral, commissions by status.
create view creator_stats with (security_invoker = true) as
select
  rc.code,
  rc.kind,
  rc.owner_name,
  rc.active,
  (select count(*) from public.referrals r where r.referrer_code = rc.code) as total_referrals,
  (select count(*)
     from public.referrals r
     join public.subscriptions s on s.phone_hash = r.referred_phone_hash
    where r.referrer_code = rc.code
      and s.banned_at is null
      and now() < s.expires_at + make_interval(hours => public.fn_setting_int('grace_hours'))
  ) as active_referrals,
  (select coalesce(sum(p.amount_xaf), 0)::bigint
     from public.payments p
     join public.referrals r on r.referred_phone_hash = p.phone_hash
    where r.referrer_code = rc.code
      and p.status = 'confirmed'
      and p.confirmed_at >= r.created_at
  ) as revenue_xaf,
  coalesce(c.pending_xaf, 0)   as commissions_pending_xaf,
  coalesce(c.available_xaf, 0) as commissions_available_xaf,
  coalesce(c.frozen_xaf, 0)    as commissions_frozen_xaf,
  coalesce(c.paid_xaf, 0)      as commissions_paid_xaf,
  coalesce(c.void_xaf, 0)      as commissions_void_xaf
from public.referral_codes rc
left join lateral (
  select
    sum(amount_xaf) filter (where status = 'pending')::bigint   as pending_xaf,
    sum(amount_xaf) filter (where status = 'available')::bigint as available_xaf,
    sum(amount_xaf) filter (where status = 'frozen')::bigint    as frozen_xaf,
    sum(amount_xaf) filter (where status = 'paid')::bigint      as paid_xaf,
    sum(amount_xaf) filter (where status = 'void')::bigint      as void_xaf
  from public.commissions
  where code = rc.code
) c on true;

-- Success rate over settled (won/lost) published tickets. Void and pending are excluded.
create view track_record with (security_invoker = true) as
with settled as (
  select result, published_at
  from public.tips
  where status = 'published' and result in ('won', 'lost')
)
select
  count(*) filter (where published_at >= now() - interval '7 days')                       as settled_7d,
  count(*) filter (where published_at >= now() - interval '7 days' and result = 'won')   as won_7d,
  count(*) filter (where published_at >= now() - interval '30 days')                      as settled_30d,
  count(*) filter (where published_at >= now() - interval '30 days' and result = 'won')  as won_30d,
  count(*)                                                                                as settled_all,
  count(*) filter (where result = 'won')                                                  as won_all
from settled;

revoke all on creator_stats from anon, authenticated;
revoke all on track_record from anon, authenticated;
