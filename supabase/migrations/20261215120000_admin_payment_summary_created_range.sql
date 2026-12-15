-- Extend the payments summary RPC with the page's record-creation date range.
--
-- The payments list can now be narrowed to payments created in a Hong Kong calendar-day range.
-- The list and the summary must agree on that filter, so the aggregate takes the same half-open
-- timestamp bounds (from inclusive, before exclusive) as the list query. The four-argument
-- function is replaced so existing callers that omit the new trailing defaults still resolve here.

drop function if exists public.admin_payment_summary(uuid, text, text, uuid[]);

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

revoke all on function public.admin_payment_summary(uuid, text, text, uuid[], timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_payment_summary(uuid, text, text, uuid[], timestamptz, timestamptz) to service_role;
