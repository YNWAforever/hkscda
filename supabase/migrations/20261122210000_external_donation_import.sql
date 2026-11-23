-- External donation import: Give Asia and Alipay exports become donations, then receipts.
--
-- Amended before its first application (the project had no donation_import_* table when this
-- was reviewed): the method constraint keeps `cod`, which the old definition allowed, and the
-- file ends with an explicit PostgREST schema reload so the API sees the new tables at once.
--
-- The source files are inconsistent: Give Asia ships real BIFF workbooks with unique
-- ids, while the Alipay export loses its transaction ids to Excel scientific notation.
-- Both therefore land in an import row that keeps the raw payload, the normalised
-- values and a fingerprint, so a row can be deduplicated even when the platform id is
-- unusable.
--
-- Financial writes go through record_imported_donation_with_audit only: donation,
-- payment and the audit row commit together, and a retry of an already imported row
-- returns the same donation instead of creating a second one.

alter table public.donation drop constraint if exists donation_method_check;
alter table public.donation add constraint donation_method_check check
  (method in ('stripe', 'payme', 'fps', 'paypal', 'manual', 'alipayhk', 'give_asia', 'cod'));

alter table public.payment drop constraint if exists payment_provider_check;
alter table public.payment add constraint payment_provider_check check
  (provider in ('stripe', 'payme', 'fps', 'paypal', 'manual', 'cod', 'alipayhk', 'give_asia'));

-- PostgREST caches the table list; this makes the new tables visible to the API at once.
notify pgrst, 'reload schema';

create table public.donation_import_batch (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('give_asia', 'alipay')),
  file_sha256 text not null unique check (char_length(file_sha256) = 64),
  file_name text not null check (char_length(file_name) between 1 and 200),
  fx_rate numeric(12, 6) check (fx_rate > 0),
  row_count integer not null check (row_count between 1 and 2000),
  imported_count integer not null default 0 check (imported_count >= 0),
  status text not null default 'previewed'
    check (status in ('previewed', 'partially_imported', 'imported')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.donation_import_row (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.donation_import_batch(id) on delete cascade,
  ordinal integer not null check (ordinal >= 1),
  fingerprint text not null check (char_length(fingerprint) = 64),
  provider_ref text,
  donor_name text,
  donor_email citext,
  amount_cents integer check (amount_cents > 0),
  currency text not null default 'HKD' check (currency in ('HKD', 'USD')),
  donation_at timestamptz,
  purpose text not null default 'general' check (purpose in ('general', 'medical', 'sponsor')),
  purpose_label text check (purpose_label is null or char_length(purpose_label) <= 200),
  raw jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'imported', 'skipped', 'failed')),
  error_code text,
  donation_id uuid references public.donation(id),
  receipt_id uuid references public.receipt(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (batch_id, ordinal),
  unique (batch_id, fingerprint)
);

alter table public.donation_import_batch enable row level security;
alter table public.donation_import_row enable row level security;
revoke all on public.donation_import_batch, public.donation_import_row from public, anon, authenticated;
grant select, insert, update on public.donation_import_batch, public.donation_import_row to service_role;

create index donation_import_row_fingerprint_idx on public.donation_import_row(fingerprint);
create index donation_import_row_batch_status_idx on public.donation_import_row(batch_id, status);
create index donation_import_row_donation_idx on public.donation_import_row(donation_id) where donation_id is not null;

-- One row, one donation, one payment, one audit row. `p_actor` must be an active
-- treasurer or admin, matching the receipt commands.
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

-- A row that failed validation or was deselected keeps its outcome for the batch view.
create or replace function public.mark_donation_import_row(
  p_row_id uuid,
  p_actor uuid,
  p_status text,
  p_error_code text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.donation_import_row%rowtype;
begin
  perform 1
  from public.admin_user a
  where a.auth_user_id = p_actor and a.status = 'active' and a.role in ('treasurer', 'admin')
  for share;
  if not found then
    raise exception 'import_admin_required' using errcode = '42501';
  end if;
  if p_status not in ('skipped', 'failed') then
    raise exception 'import_row_status_invalid' using errcode = '22023';
  end if;
  select * into v_row from public.donation_import_row where id = p_row_id for update;
  if not found then
    raise exception 'import_row_not_found' using errcode = '22023';
  end if;
  if v_row.status = 'imported' then
    raise exception 'import_row_already_imported' using errcode = '22023';
  end if;
  update public.donation_import_row
  set status = p_status, error_code = p_error_code, updated_at = pg_catalog.now()
  where id = p_row_id;
end $$;

revoke all on function public.mark_donation_import_row(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.mark_donation_import_row(uuid, uuid, text, text) to service_role;
