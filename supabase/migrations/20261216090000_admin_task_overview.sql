-- Return every role-scoped task count and oldest timestamp in one call.
-- Task overview previously ran one exact-count query per card on every page load.

create or replace function public.admin_task_overview(p_role text)
returns table (task_key text, item_count bigint, oldest_at timestamptz)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if p_role = 'staff' then
    return query
      select 'adoption_unassigned'::text, count(*)::bigint, min(created_at)
      from public.adoption_case
      where assigned_to is null and closed_at is null
      union all
      select 'followup_overdue'::text, count(*)::bigint, min(due_at)
      from public.adoption_followup
      where completed_at is null and due_at < now()
      union all
      select 'volunteer_pending'::text, count(*)::bigint, min(created_at)
      from public.volunteer_registration
      where status = 'pending'
      union all
      select 'animal_missing_photo'::text, count(*)::bigint, min(created_at)
      from public.animals
      where retired_at is null and (image_url is null or image_url = '');
  elsif p_role = 'treasurer' then
    return query
      select 'payment_pending'::text, count(*)::bigint, min(created_at)
      from public.payment
      where status = 'pending'
      union all
      select 'delivery_attention'::text, count(*)::bigint, min(created_at)
      from public.donation_delivery_job
      where status in ('retryable', 'attention_required')
      union all
      select 'sponsorship_proof_pending'::text, count(*)::bigint, min(created_at)
      from public.sponsorship_payment_proof
      where review_status = 'pending'
      union all
      select 'sponsorship_followup'::text, count(*)::bigint, min(created_at)
      from public.sponsorship_pledge
      where status = 'needs_followup';
  elsif p_role = 'admin' then
    return query
      select 'content_drafts'::text, count(*)::bigint, min(created_at)
      from public.content_item
      where status = 'draft'
      union all
      select 'content_expired'::text, count(*)::bigint, min(effective_until)
      from public.content_item
      where status in ('draft', 'published')
        and effective_until is not null
        and effective_until < now()
      union all
      select 'media_failed'::text, count(*)::bigint, min(created_at)
      from (
        select created_at
        from public.animal_publication_media_copy
        where repair_status = 'failed'
        union all
        select created_at
        from public.content_public_asset
        where repair_status = 'failed'
      ) failed_media
      union all
      select 'adoption_unassigned'::text, count(*)::bigint, min(created_at)
      from public.adoption_case
      where assigned_to is null and closed_at is null
      union all
      select 'delivery_attention'::text, count(*)::bigint, min(created_at)
      from public.donation_delivery_job
      where status in ('retryable', 'attention_required');
  else
    return;
  end if;
end $$;

revoke all on function public.admin_task_overview(text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_task_overview(text) to service_role;

create index if not exists content_item_drafts_created_idx
  on public.content_item(created_at)
  where status = 'draft';
create index if not exists content_item_live_expiry_idx
  on public.content_item(effective_until)
  where status in ('draft', 'published') and effective_until is not null;
create index if not exists payment_pending_created_idx
  on public.payment(created_at)
  where status = 'pending';
create index if not exists sponsorship_payment_proof_pending_created_idx
  on public.sponsorship_payment_proof(created_at)
  where review_status = 'pending';
create index if not exists sponsorship_pledge_followup_created_idx
  on public.sponsorship_pledge(created_at)
  where status = 'needs_followup';
create index if not exists animal_publication_media_failed_created_idx
  on public.animal_publication_media_copy(created_at)
  where repair_status = 'failed';
create index if not exists content_public_asset_failed_created_idx
  on public.content_public_asset(created_at)
  where repair_status = 'failed';
create index if not exists animals_missing_photo_created_idx
  on public.animals(created_at)
  where retired_at is null and (image_url is null or image_url = '');
create index if not exists adoption_case_unassigned_created_idx
  on public.adoption_case(created_at)
  where assigned_to is null and closed_at is null;
