-- A batch row with no import rows cannot be resumed, and file_sha256 is unique, so the same
-- file is then refused as duplicate_file. Both writes live in this function. A row failure
-- rolls the batch back with them. There is no exception handler. search_path is pinned to
-- empty and every reference is schema-qualified. service_role only.

create or replace function public.insert_donation_import_batch_with_rows(
  p_platform text,
  p_file_sha256 text,
  p_file_name text,
  p_fx_rate numeric,
  p_created_by uuid,
  p_rows jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch_id uuid;
  v_rows jsonb;
begin
  perform 1
  from auth.users u
  where u.id = p_created_by
    and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until <= pg_catalog.clock_timestamp())
  for share;
  if not found then
    raise exception 'import_admin_required' using errcode = '42501';
  end if;

  perform 1
  from public.admin_user a
  where a.auth_user_id = p_created_by
    and a.status = 'active'
    and a.role in ('treasurer', 'admin')
  for share;
  if not found then
    raise exception 'import_admin_required' using errcode = '42501';
  end if;

  if p_rows is null
     or pg_catalog.jsonb_typeof(p_rows) <> 'array'
     or pg_catalog.jsonb_array_length(p_rows) < 1 then
    raise exception 'import_rows_required' using errcode = '22023';
  end if;

  insert into public.donation_import_batch (
    platform, file_sha256, file_name, fx_rate, row_count, created_by
  ) values (
    p_platform,
    p_file_sha256,
    p_file_name,
    p_fx_rate,
    pg_catalog.jsonb_array_length(p_rows),
    p_created_by
  )
  returning id into v_batch_id;

  with inserted as (
    insert into public.donation_import_row (
      batch_id,
      ordinal,
      fingerprint,
      provider_ref,
      donor_name,
      donor_email,
      amount_cents,
      currency,
      donation_at,
      purpose,
      purpose_label,
      raw,
      status
    )
    select
      v_batch_id,
      (item->>'ordinal')::integer,
      item->>'fingerprint',
      nullif(item->>'provider_ref', ''),
      nullif(item->>'donor_name', ''),
      nullif(item->>'donor_email', ''),
      nullif(item->>'amount_cents', '')::integer,
      coalesce(item->>'currency', 'HKD'),
      nullif(item->>'donation_at', '')::timestamptz,
      coalesce(item->>'purpose', 'general'),
      nullif(item->>'purpose_label', ''),
      coalesce(item->'raw', '{}'::jsonb),
      'pending'
    from pg_catalog.jsonb_array_elements(p_rows) as item
    returning id, ordinal
  )
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object('id', inserted.id, 'ordinal', inserted.ordinal)
      order by inserted.ordinal
    ),
    '[]'::jsonb
  )
  into v_rows
  from inserted;

  return pg_catalog.jsonb_build_object('batchId', v_batch_id, 'rows', v_rows);
end;
$$;

revoke all on function public.insert_donation_import_batch_with_rows(text, text, text, numeric, uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.insert_donation_import_batch_with_rows(text, text, text, numeric, uuid, jsonb)
  to service_role;
