-- INV-08 belt and braces: whatever earlier migrations did, anon and authenticated hold nothing in
-- schema public, and functions are not executable by PUBLIC. Only the server (service_role) talks
-- to the database (ADR-02). No RLS policies are defined on purpose.

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
