-- T-03 (INV-01, INV-08): anon and authenticated can neither read nor write any object in schema
-- public; RLS is enabled AND forced on every table. Loops over the catalogue, so a new table that
-- forgets its lockdown fails CI automatically.
begin;
create extension if not exists pgtap with schema extensions;

select plan(12);

select is_empty(
  $$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity $$,
  'RLS is enabled on every table in public'
);

select is_empty(
  $$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relforcerowsecurity $$,
  'RLS is forced on every table in public'
);

select is_empty(
  $$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
       and has_table_privilege('anon', c.oid,
             'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') $$,
  'anon holds no privilege on any table or view in public'
);

select is_empty(
  $$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
       and has_table_privilege('authenticated', c.oid,
             'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') $$,
  'authenticated holds no privilege on any table or view in public'
);

select is_empty(
  $$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'S'
       and (has_sequence_privilege('anon', c.oid, 'USAGE, SELECT, UPDATE')
            or has_sequence_privilege('authenticated', c.oid, 'USAGE, SELECT, UPDATE')) $$,
  'anon and authenticated hold no privilege on any sequence in public'
);

select is_empty(
  $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and not exists (select 1 from pg_depend d
                       where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
       and (has_function_privilege('anon', p.oid, 'EXECUTE')
            or has_function_privilege('authenticated', p.oid, 'EXECUTE')) $$,
  'anon and authenticated cannot execute any function in public'
);

select is_empty(
  $$ select policyname from pg_policies where schemaname = 'public' $$,
  'no RLS policy exists in public (server-only access, ADR-02)'
);

select isnt_empty(
  $$ select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = 'payments' $$,
  'the catalogue loop actually sees the schema'
);

-- Behavioural checks: the denial is real, not just a catalogue artefact.
set local role anon;
select throws_ok('select * from public.payments', '42501', null, 'anon cannot read payments');
select throws_ok('select * from public.tips', '42501', null, 'anon cannot read tips');
reset role;

set local role authenticated;
select throws_ok(
  $$ insert into public.subscriptions (phone_hash, expires_at)
     values (decode(repeat('ab', 32), 'hex'), now() + interval '30 days') $$,
  '42501', null, 'authenticated cannot create a subscription (INV-01)'
);
reset role;

-- The server role still works (otherwise the lockdown would be trivially "secure").
set local role service_role;
select lives_ok('select count(*) from public.payments', 'service_role can read payments');
reset role;

select * from finish();
rollback;
