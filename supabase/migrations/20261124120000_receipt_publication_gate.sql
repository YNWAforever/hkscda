-- A receipt is allocated and its PDF rendered before staff have checked it. Keep it invisible to
-- the donor until a treasurer or admin publishes it; the PDF sits in the private bucket in the
-- meantime and staff can still download it from the back office.
--
-- Existing rows stay unpublished on purpose: every receipt issued before this gate existed needs
-- the same verification, and publishing is a single click per receipt.
alter table public.receipt add column published_at timestamptz;

create function public.publish_receipt_with_audit(
  p_receipt_id uuid,
  p_actor uuid
)
returns table (receipt_id uuid, published_at timestamptz, changed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_receipt public.receipt%rowtype;
  v_published_at timestamptz;
  v_changed boolean := false;
begin
  if not exists (
    select 1 from public.admin_user
    where auth_user_id = p_actor
      and status = 'active'
      and role in ('treasurer', 'admin')
  ) then
    raise exception 'receipt_publish_admin_required' using errcode = '42501';
  end if;

  select * into v_receipt
  from public.receipt
  where id = p_receipt_id
  for update;
  if not found or v_receipt.status <> 'issued' then
    raise exception 'receipt_not_issued' using errcode = '22023';
  end if;
  if v_receipt.pdf_url is null then
    raise exception 'receipt_pdf_missing' using errcode = '22023';
  end if;

  if v_receipt.published_at is null then
    v_published_at := pg_catalog.clock_timestamp();
    update public.receipt set published_at = v_published_at where id = v_receipt.id;
    insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
    values (
      p_actor, 'receipt.publish', 'receipt', v_receipt.id::text,
      pg_catalog.jsonb_build_object(
        'publishedAt', v_published_at,
        'supporterId', v_receipt.supporter_id,
        'receiptNo', v_receipt.receipt_no
      )
    );
    v_changed := true;
  else
    v_published_at := v_receipt.published_at;
  end if;

  return query select v_receipt.id, v_published_at, v_changed;
end;
$$;

revoke all on function public.publish_receipt_with_audit(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.publish_receipt_with_audit(uuid, uuid)
  to service_role;
