-- Speed up the admin payments page.
--
-- The summary RPC compared every receipt's donation_ids array against a single large aggregate
-- array, which is quadratic at production scale (the admin page repeatedly measured ~1.75s
-- server-side). Matching issued receipts through unnest + hash anti join keeps the same
-- multi-donation receipt semantics in a set-based plan.
--
-- Add the list-order indexes the payments page needs for its default newest-first view and
-- common status/provider filters, plus a GIN index for receipt.donation_ids overlap lookups.

create index if not exists payment_admin_created_idx
  on public.payment (created_at desc nulls last, id desc);

create index if not exists payment_admin_status_created_idx
  on public.payment (status, created_at desc nulls last, id desc);

create index if not exists payment_admin_provider_created_idx
  on public.payment (provider, created_at desc nulls last, id desc);

create index if not exists receipt_donation_ids_gin_idx
  on public.receipt using gin (donation_ids);

create or replace function public.admin_payment_summary(
  p_actor uuid,
  p_status text default 'all',
  p_provider text default 'all',
  p_payment_ids uuid[] default null,
  p_created_from timestamptz default null,
  p_created_before timestamptz default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform 1
  from public.admin_user a
  where a.auth_user_id = p_actor
    and a.status = 'active'
    and a.role in ('staff', 'treasurer', 'admin');
  if not found then
    raise exception 'payment_summary_admin_required' using errcode = '42501';
  end if;

  with filtered as materialized (
    select
      p.provider,
      p.status,
      p.amount_cents,
      coalesce(p.refunded_cents, 0) as refunded_cents,
      d.id as donation_id,
      d.status as donation_status,
      d.receipt_requested
    from public.payment p
    join public.donation d on d.id = p.donation_id
    where (p_status is null or p_status = 'all' or p.status = p_status)
      and (p_provider is null or p_provider = 'all' or p.provider = p_provider)
      and (p_payment_ids is null or p.id = any(p_payment_ids))
      and (p_created_from is null or p.created_at >= p_created_from)
      and (p_created_before is null or p.created_at < p_created_before)
  ),
  receipt_candidates as (
    select distinct f.donation_id
    from filtered f
    where f.donation_status = 'succeeded'
      and f.receipt_requested
      and f.amount_cents - f.refunded_cents > 0
  ),
  issued as (
    select distinct u.donation_id
    from public.receipt r
    cross join lateral pg_catalog.unnest(r.donation_ids) as u(donation_id)
    where r.status = 'issued'
  )
  select pg_catalog.jsonb_build_object(
    'awaitingReconcile',
      (select pg_catalog.count(*)
       from filtered f
       where f.status = 'pending' and f.provider in ('fps', 'payme', 'manual')),
    'awaitingReceipt',
      (select pg_catalog.count(*)
       from receipt_candidates c
       where not exists (select 1 from issued i where i.donation_id = c.donation_id)),
    'confirmedAmountCents',
      (select coalesce(pg_catalog.sum(f.amount_cents - f.refunded_cents), 0)::bigint
       from filtered f
       where f.status = 'succeeded')
  )
  into v_result;

  return v_result;
end $$;

revoke all on function public.admin_payment_summary(uuid, text, text, uuid[], timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_payment_summary(uuid, text, text, uuid[], timestamptz, timestamptz) to service_role;
