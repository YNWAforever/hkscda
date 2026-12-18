create or replace function public.admin_task_overview(p_role text)
returns table (task_key text, item_count bigint, oldest_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select 'adoption_unassigned'::text, count(*), min(created_at)
  from public.adoption_case where assigned_to is null and closed_at is null
  having p_role in ('admin','staff')
  union all
  select 'followup_overdue', count(*), min(due_at)
  from public.adoption_followup where completed_at is null and due_at < now()
  having p_role in ('admin','staff')
  union all
  select 'volunteer_pending', count(*), min(created_at)
  from public.volunteer_registration where status='pending'
  having p_role in ('admin','staff')
  union all
  select 'animal_missing_photo', count(*), min(created_at)
  from public.animals where retired_at is null and type in ('cat','dog') and (image_url is null or image_url='')
  having p_role in ('admin','staff')
  union all
  select 'payment_pending', count(*), min(created_at)
  from public.payment where status='pending' and provider in ('fps','payme','manual')
  having p_role in ('admin','treasurer')
  union all
  select 'delivery_attention', count(*), min(created_at)
  from public.donation_delivery_job where status in ('retryable','attention_required')
  having p_role in ('admin','treasurer')
  union all
  select 'sponsorship_proof_pending', count(*), min(created_at)
  from public.sponsorship_payment_proof where review_status='pending'
  having p_role in ('admin','treasurer')
  union all
  select 'sponsorship_followup', count(*), min(created_at)
  from public.sponsorship_pledge where status='needs_followup'
  having p_role in ('admin','treasurer')
  union all
  select 'content_drafts', count(*), min(created_at)
  from public.content_item where status='draft'
  having p_role='admin'
  union all
  select 'content_expired', count(*), min(effective_until)
  from public.content_item where status in ('draft','published') and effective_until < now()
  having p_role='admin'
  union all
  select 'media_failed', count(*), min(created_at) from (
    select created_at from public.animal_publication_media_copy where repair_status='failed'
    union all
    select created_at from public.content_public_asset where repair_status='failed'
  ) failed_media having p_role='admin';
$$;
revoke all on function public.admin_task_overview(text) from public, anon, authenticated;
grant execute on function public.admin_task_overview(text) to service_role;
