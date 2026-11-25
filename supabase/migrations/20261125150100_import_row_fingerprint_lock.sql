-- Concurrent imports could record the same donation twice.
--
-- record_imported_donation_with_audit (20261122210000) locked only its own import row. Two
-- different files with overlapping rows, applied at the same moment, each held a different
-- row with the same fingerprint, and neither re-checked the fingerprint, so both created a
-- donation. Alipay rows often have no provider_ref, so the payment's (provider, provider_ref)
-- unique index did not stop the second one either.
--
-- This redefinition is the 20261122210000 body with one addition after the row's status
-- checks: a transaction-scoped advisory lock on the row's fingerprint, then a refusal
-- (`import_duplicate_row`) when another row with that fingerprint is already imported. The
-- app maps that to the row outcome `duplicate_row` and marks only that row failed; the rest of
-- the batch continues. Same signature, same grants.
--
-- No unique index is added on the fingerprint: a database that already holds such a duplicate
-- would fail the migration, and the lock plus re-check closes the race for every new import.

create or replace function public.record_imported_donation_with_audit(
  p_row_id uuid,
  p_actor uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.donation_import_row%rowtype;
  v_batch public.donation_import_batch%rowtype;
  v_supporter public.supporter%rowtype;
  v_donation uuid;
  v_payment uuid;
  v_provider text;
  v_amount integer;
  v_receipt_requested boolean := true;
begin
  perform 1
  from auth.users u
  where u.id = p_actor
    and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until <= pg_catalog.clock_timestamp())
  for share;
  if not found then
    raise exception 'import_admin_required' using errcode = '42501';
  end if;

  perform 1
  from public.admin_user a
  where a.auth_user_id = p_actor
    and a.status = 'active'
    and a.role in ('treasurer', 'admin')
  for share;
  if not found then
    raise exception 'import_admin_required' using errcode = '42501';
  end if;

  select * into v_row from public.donation_import_row where id = p_row_id for update;
  if not found then
    raise exception 'import_row_not_found' using errcode = '22023';
  end if;
  if v_row.status = 'imported' then
    return pg_catalog.jsonb_build_object(
      'donationId', v_row.donation_id, 'receiptRequested', true, 'replayed', true
    );
  end if;
  if v_row.status <> 'pending' then
    raise exception 'import_row_not_retryable' using errcode = '22023';
  end if;

  -- Two different files can carry the same donation (an Alipay row often has no provider_ref,
  -- so the payment's unique (provider, provider_ref) index cannot catch it). Serialise every
  -- import of one fingerprint, then refuse the row when another import row with that
  -- fingerprint has already been imported. The waiter re-reads after the holder commits.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('donation_import_fingerprint:' || v_row.fingerprint)
  );
  perform 1
  from public.donation_import_row other
  where other.fingerprint = v_row.fingerprint
    and other.status = 'imported'
    and other.id <> v_row.id;
  if found then
    raise exception 'import_duplicate_row' using errcode = '23505';
  end if;

  select * into v_batch from public.donation_import_batch where id = v_row.batch_id;
  if not found then
    raise exception 'import_row_not_found' using errcode = '22023';
  end if;

  v_amount := v_row.amount_cents;
  if v_amount is null or v_amount < 100 or v_amount > 50000000 then
    raise exception 'import_row_invalid_amount' using errcode = '22023';
  end if;
  if v_row.donor_email is null then
    raise exception 'import_row_missing_email' using errcode = '22023';
  end if;
  if v_row.donation_at is null then
    raise exception 'import_row_invalid_date' using errcode = '22023';
  end if;

  v_provider := case when v_batch.platform = 'alipay' then 'alipayhk' else 'give_asia' end;

  begin
    insert into public.supporter(name, email, phone, language, tags, source)
    values (
      coalesce(nullif(pg_catalog.btrim(v_row.donor_name), ''), pg_catalog.split_part(v_row.donor_email::text, '@', 1)),
      pg_catalog.lower(v_row.donor_email::text),
      null,
      'zh-HK',
      array['imported_donor'],
      'import:' || v_batch.platform
    )
    on conflict (email) do update
      set updated_at = pg_catalog.now()
    returning * into v_supporter;
  exception when unique_violation then
    raise exception 'import_supporter_unavailable' using errcode = '22023';
  end;
  if v_supporter.id is null or v_supporter.deleted_at is not null then
    raise exception 'import_supporter_unavailable' using errcode = '22023';
  end if;

  insert into public.supporter_role(supporter_id, role)
  values (v_supporter.id, 'donor')
  on conflict do nothing;

  insert into public.donation(
    supporter_id, amount_cents, currency, purpose, custom_purpose, type, status, method,
    receipt_requested, contact_name, contact_email, contact_phone, contact_language, created_at
  )
  values (
    v_supporter.id, v_amount, 'HKD', v_row.purpose, v_row.purpose_label, 'one_time', 'succeeded',
    v_provider, v_receipt_requested, v_supporter.name, v_supporter.email, v_supporter.phone,
    v_supporter.language, v_row.donation_at
  )
  returning id into v_donation;

  begin
    insert into public.payment(
      donation_id, provider, provider_ref, amount_cents, status, received_at, reconciled_by,
      bank_reference, created_at
    )
    values (
      v_donation, v_provider, v_row.provider_ref, v_amount, 'succeeded', v_row.donation_at,
      p_actor, null, v_row.donation_at
    )
    returning id into v_payment;
  exception when unique_violation then
    raise exception 'import_duplicate_payment' using errcode = '23505';
  end;

  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  values (
    p_actor, 'donation.import', 'donation', v_donation::text,
    pg_catalog.jsonb_build_object(
      'batchId', v_batch.id,
      'rowId', v_row.id,
      'platform', v_batch.platform,
      'providerRef', v_row.provider_ref,
      'amountCents', v_amount,
      'currency', v_row.currency,
      'fxRate', v_batch.fx_rate,
      'donationAt', v_row.donation_at,
      'fingerprint', v_row.fingerprint
    )
  );

  update public.donation_import_row
  set status = 'imported', donation_id = v_donation, error_code = null, updated_at = pg_catalog.now()
  where id = v_row.id;

  update public.donation_import_batch b
  set imported_count = b.imported_count + 1,
      status = case
        when b.imported_count + 1 >= b.row_count then 'imported'
        else 'partially_imported'
      end,
      updated_at = pg_catalog.now()
  where b.id = v_batch.id;

  return pg_catalog.jsonb_build_object(
    'donationId', v_donation,
    'paymentId', v_payment,
    'receiptRequested', v_receipt_requested,
    'replayed', false
  );
end $$;

revoke all on function public.record_imported_donation_with_audit(uuid, uuid) from public, anon, authenticated;
grant execute on function public.record_imported_donation_with_audit(uuid, uuid) to service_role;
