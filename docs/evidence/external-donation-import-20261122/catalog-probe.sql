-- Read-only catalog probe for the external donation import migration.
-- Run before and after applying
-- 20261122210000_external_donation_import.sql and diff the two outputs.
-- Every statement is a SELECT; nothing here writes.

select 'tables' as section, c.relname as object, c.relrowsecurity as detail
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('donation_import_batch', 'donation_import_row')
order by c.relname;

select 'columns' as section,
       c.relname || '.' || a.attname as object,
       format_type(a.atttypid, a.atttypmod) as detail
from pg_attribute a
join pg_class c on c.oid = a.attrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('donation_import_batch', 'donation_import_row')
  and a.attnum > 0
  and not a.attisdropped
order by c.relname, a.attnum;

select 'functions' as section,
       p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as object,
       'security definer=' || p.prosecdef || ' search_path=' || coalesce(array_to_string(p.proconfig, ','), 'none')
         as detail
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('record_imported_donation_with_audit', 'mark_donation_import_row')
order by p.proname;

select 'grants' as section, r.routine_name as object, r.grantee || ':' || r.privilege_type as detail
from information_schema.routine_privileges r
where r.routine_schema = 'public'
  and r.routine_name in ('record_imported_donation_with_audit', 'mark_donation_import_row')
order by r.routine_name, r.grantee;

select 'table-grants' as section, t.table_name || ':' || t.grantee as object, t.privilege_type as detail
from information_schema.role_table_grants t
where t.table_schema = 'public'
  and t.table_name in ('donation_import_batch', 'donation_import_row')
order by t.table_name, t.grantee, t.privilege_type;

select 'widened-constraint' as section, conname as object, pg_get_constraintdef(oid, true) as detail
from pg_constraint
where conrelid in ('public.donation'::regclass, 'public.payment'::regclass)
  and conname in ('donation_method_check', 'payment_provider_check')
order by conname;
