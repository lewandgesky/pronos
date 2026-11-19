-- The dev seed carries the VIP canary used by T-05 (M1), and only inside VIP sections (INV-02).
begin;
create extension if not exists pgtap with schema extensions;

select plan(2);

select isnt_empty(
  $$ select 1 from public.tips t join public.tip_legs l on l.tip_id = t.id
     where l.pick like '%CANARY_VIP_7f3a%' $$,
  'the seed contains the VIP canary'
);

select is_empty(
  $$ select t.id from public.tips t
     join public.sections s on s.slug = t.section_slug
     left join public.tip_legs l on l.tip_id = t.id
     where s.tier <> 'vip'
       and (t.analysis like '%CANARY_VIP%' or l.pick like '%CANARY_VIP%'
            or l.competition like '%CANARY_VIP%') $$,
  'the canary never appears in a free section'
);

select * from finish();
rollback;
