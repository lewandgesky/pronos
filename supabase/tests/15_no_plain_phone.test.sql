-- T-20 (INV-03), schema half: no column of schema public can hold a phone number in clear. Every
-- column whose name speaks of a phone or WhatsApp number is binary (HMAC or application-encrypted).
-- Loops over the catalogue, so a new column fails CI automatically. The stored-data half runs in
-- CI after the e2e and load tests (scripts/check-no-phone-db.sql), the log half with
-- scripts/check-no-phone.mjs.
begin;
create extension if not exists pgtap with schema extensions;

select plan(3);

select is_empty(
  $$ select c.relname || '.' || a.attname
       from pg_attribute a
       join pg_class c on c.oid = a.attrelid
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
        and a.attnum > 0 and not a.attisdropped
        and a.attname ~* '(phone|msisdn|whatsapp|mobile|tel(ephone)?$|number$)'
        and format_type(a.atttypid, a.atttypmod) <> 'bytea' $$,
  'T-20: phone-like columns are all bytea (hash or encrypted), never text'
);

select isnt_empty(
  $$ select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid
      where c.relname = 'payments' and a.attname = 'phone_hash' $$,
  'the catalogue loop actually sees the phone hash columns'
);

-- The seed itself stores no number in clear in any text or json column.
select is_empty(
  $$ select 1 from public.webhook_events where payload::text ~ '(^|[^0-9])6[0-9]{8}([^0-9]|$)' $$,
  'T-20: no phone number in stored webhook payloads'
);

select * from finish();
rollback;
