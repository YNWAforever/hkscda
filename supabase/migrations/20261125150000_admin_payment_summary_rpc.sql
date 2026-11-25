-- Payments page summary, computed in the database.
--
-- The admin payments list read every payment matching its filters, then every receipt for
-- those donations in chunks of 200, on each page load and filter change, only to compute three
-- numbers. This read-only RPC returns the same three figures from one statement, with the
-- semantics of summarizePayments() in src/lib/donations/adminPayments.ts:
--
--   awaitingReconcile     payments that are `pending` from a manual provider (fps, payme, manual)
--   awaitingReceipt       distinct donations that succeeded, asked for a receipt, keep a positive
--                         amount after the PAYMENT's partial refund, and have no `issued` receipt
--                         (a void receipt does not count)
--   confirmedAmountCents  sum over `succeeded` payments of amount_cents - refunded_cents
--
-- `p_status` and `p_provider` are the list filters ('all' or one value); `p_payment_ids`, when
-- given, limits the summary to the ids a free-text search resolved to (the caller caps that set).
-- Service role only; the actor must be an active staff, treasurer or admin user, matching the
-- roles the /api/admin/payments route admits.

create or replace function public.admin_payment_summary(
  p_actor uuid,
  p_status text default 'all',
  p_provider text default 'all',
  p_payment_ids uuid[] default null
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

  with filtered as (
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
  ),
  receipt_candidates as (
    select distinct f.donation_id
    from filtered f
    where f.donation_status = 'succeeded'
      and f.receipt_requested
      and f.amount_cents - f.refunded_cents > 0
  ),
  issued as (
    select distinct pg_catalog.unnest(r.donation_ids) as donation_id
    from public.receipt r
    where r.status = 'issued'
      and r.donation_ids && (select pg_catalog.array_agg(c.donation_id) from receipt_candidates c)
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

revoke all on function public.admin_payment_summary(uuid, text, text, uuid[])
  from public, anon, authenticated, service_role;
grant execute on function public.admin_payment_summary(uuid, text, text, uuid[]) to service_role;
