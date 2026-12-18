-- T-20 (INV-03), stored-data half: after the e2e and load tests have created hundreds of orders,
-- no text, varchar or json(b) column of schema public contains a Cameroon mobile number in clear.
-- Usage: psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/check-no-phone-db.sql
do $$
declare
  col record;
  hits bigint;
  total bigint := 0;
  scanned int := 0;
begin
  for col in
    select c.relname as tbl, a.attname as colname
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped
       and format_type(a.atttypid, a.atttypmod) ~ '^(text|character varying|jsonb?)'
  loop
    execute format(
      'select count(*) from public.%I where %I::text ~ %L',
      col.tbl, col.colname, '(^|[^0-9a-zA-Z_-])(\+?237[ .]?)?6([ .]?[0-9]){8}([^0-9a-zA-Z_-]|$)')
      into hits;
    scanned := scanned + 1;
    if hits > 0 then
      raise warning 'T-20: % row(s) of %.% hold a phone number in clear', hits, col.tbl, col.colname;
      total := total + hits;
    end if;
  end loop;
  if total > 0 then
    raise exception 'T-20 FAILED: % row(s) with a phone number in clear', total;
  end if;
  raise notice 'T-20 ok: % text/json columns scanned', scanned;
end $$;
