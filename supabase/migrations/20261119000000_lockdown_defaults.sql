-- INV-08 / §6.7: nothing created in schema public is ever granted to anon or authenticated.
-- Default privileges only apply to objects created by the role that sets them, so we set them
-- both for the current role and explicitly for `postgres` (the role Supabase migrations run as).
-- T-03 (supabase/tests/00_access_lockdown.test.sql) is the real guard: it checks every object.

alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;

alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;

-- EXECUTE on functions is granted to PUBLIC globally; a per-schema rule cannot remove it.
alter default privileges for role postgres revoke execute on functions from public;
