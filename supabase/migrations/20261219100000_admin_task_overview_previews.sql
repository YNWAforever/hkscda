create or replace function public.admin_task_overview_v2(p_role text)
returns table (
  task_key text,
  item_count bigint,
  oldest_at timestamptz,
  previews jsonb
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with metrics as (
    select m.task_key, m.item_count, m.oldest_at
    from public.admin_task_overview(p_role) m
  ),
  preview_lists as (
    select
      'adoption_unassigned'::text as task_key,
      (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'id', c.id::text,
              'title', c.applicant_name,
              'subtitle', c.animal_type,
              'at', c.created_at
            )
            order by c.created_at, c.id
          ),
          '[]'::jsonb
        )
        from (
          select c.id, c.applicant_name, c.animal_type, c.created_at
          from public.adoption_case c
          where p_role in ('admin', 'staff')
            and c.assigned_to is null
            and c.closed_at is null
          order by c.created_at, c.id
          limit 2
        ) c
      ) as previews
    union all
    select
      'followup_overdue',
      (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'id', f.id::text,
              'title', f.title,
              'subtitle', f.priority,
              'caseId', f.adoption_case_id::text,
              'at', f.due_at
            )
            order by f.due_at, f.id
          ),
          '[]'::jsonb
        )
        from (
          select f.id, f.title, f.priority, f.adoption_case_id, f.due_at
          from public.adoption_followup f
          where p_role in ('admin', 'staff')
            and f.completed_at is null
            and f.due_at < now()
          order by f.due_at, f.id
          limit 2
        ) f
      )
    union all
    select
      'volunteer_pending',
      (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'id', v.id::text,
              'title', v.contact_name,
              'subtitle', va.title,
              'at', v.created_at
            )
            order by v.created_at, v.id
          ),
          '[]'::jsonb
        )
        from (
          select vr.id, vr.contact_name, vr.activity_id, vr.created_at
          from public.volunteer_registration vr
          where p_role in ('admin', 'staff')
            and vr.status = 'pending'
          order by vr.created_at, vr.id
          limit 2
        ) v
        left join public.volunteer_activity va on va.id = v.activity_id
      )
    union all
    select
      'animal_missing_photo',
      (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'id', a.id::text,
              'title', a.name,
              'subtitle', a.type,
              'at', a.created_at
            )
            order by a.created_at, a.id
          ),
          '[]'::jsonb
        )
        from (
          select a.id, a.name, a.type, a.created_at
          from public.animals a
          where p_role in ('admin', 'staff')
            and a.retired_at is null
            and a.type in ('cat', 'dog')
            and (a.image_url is null or a.image_url = '')
            and a.photo_declined_at is null
            and not exists (
              select 1
              from public.animal_draft d
              where d.id = a.id
                and nullif(d.body ->> 'draft_image_path', '') is not null
            )
          order by a.created_at, a.id
          limit 2
        ) a
      )
    union all
    select
      'payment_pending',
      (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'id', p.id::text,
              'title', p.supporter_name,
              'subtitle', p.provider,
              'provider', p.provider,
              'amountCents', p.amount_cents,
              'at', p.created_at
            )
            order by p.created_at, p.id
          ),
          '[]'::jsonb
        )
        from (
          select p.id, p.provider, p.amount_cents, p.created_at, s.name as supporter_name
          from public.payment p
          join public.donation d on d.id = p.donation_id
          join public.supporter s on s.id = d.supporter_id
          where p_role in ('admin', 'treasurer')
            and p.status = 'pending'
            and p.provider in ('fps', 'payme', 'manual')
          order by p.created_at, p.id
          limit 2
        ) p
      )
    union all
    select
      'delivery_attention',
      (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'id', j.id::text,
              'title', j.supporter_name,
              'subtitle', j.status,
              'at', j.created_at
            )
            order by j.created_at, j.id
          ),
          '[]'::jsonb
        )
        from (
          select j.id, j.status, j.created_at, s.name as supporter_name
          from public.donation_delivery_job j
          join public.donation d on d.id = j.donation_id
          join public.supporter s on s.id = d.supporter_id
          where p_role in ('admin', 'treasurer')
            and j.status in ('retryable', 'attention_required')
          order by j.created_at, j.id
          limit 2
        ) j
      )
    union all
    select
      'sponsorship_proof_pending',
      (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'id', proof.id::text,
              'title', proof.supporter_name,
              'subtitle', proof.payment_method,
              'provider', proof.payment_method,
              'amountCents', proof.amount_cents,
              'at', proof.created_at
            )
            order by proof.created_at, proof.id
          ),
          '[]'::jsonb
        )
        from (
          select
            proof.id,
            proof.payment_method,
            proof.amount_cents,
            proof.created_at,
            s.name as supporter_name
          from public.sponsorship_payment_proof proof
          join public.sponsorship_pledge pledge on pledge.id = proof.pledge_id
          join public.supporter s on s.id = pledge.supporter_id
          where p_role in ('admin', 'treasurer')
            and proof.review_status = 'pending'
          order by proof.created_at, proof.id
          limit 2
        ) proof
      )
    union all
    select
      'sponsorship_followup',
      (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'id', pledge.id::text,
              'title', pledge.supporter_name,
              'subtitle', pledge.status,
              'amountCents', pledge.amount_cents,
              'at', pledge.created_at
            )
            order by pledge.created_at, pledge.id
          ),
          '[]'::jsonb
        )
        from (
          select pledge.id, pledge.status, pledge.amount_cents, pledge.created_at, s.name as supporter_name
          from public.sponsorship_pledge pledge
          join public.supporter s on s.id = pledge.supporter_id
          where p_role in ('admin', 'treasurer')
            and pledge.status = 'needs_followup'
          order by pledge.created_at, pledge.id
          limit 2
        ) pledge
      )
    union all
    select
      'content_drafts',
      (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'id', item.id::text,
              'title', item.title,
              'subtitle', item.status,
              'at', item.updated_at
            )
            order by item.created_at, item.id
          ),
          '[]'::jsonb
        )
        from (
          select item.id, item.title, item.status, item.created_at, item.updated_at
          from public.content_item item
          where p_role = 'admin'
            and item.status = 'draft'
          order by item.created_at, item.id
          limit 2
        ) item
      )
    union all
    select
      'content_expired',
      (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'id', item.id::text,
              'title', item.title,
              'subtitle', item.status,
              'at', item.effective_until
            )
            order by item.effective_until, item.id
          ),
          '[]'::jsonb
        )
        from (
          select item.id, item.title, item.status, item.effective_until
          from public.content_item item
          where p_role = 'admin'
            and item.status in ('draft', 'published')
            and item.effective_until < now()
          order by item.effective_until, item.id
          limit 2
        ) item
      )
    union all
    select
      'media_failed',
      (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'id', failed.id,
              'title', null,
              'subtitle', failed.kind,
              'kind', failed.kind,
              'at', failed.created_at
            )
            order by failed.created_at, failed.id
          ),
          '[]'::jsonb
        )
        from (
          select 'animal'::text as kind, media.public_path as id, media.created_at
          from public.animal_publication_media_copy media
          where p_role = 'admin'
            and media.repair_status = 'failed'
          union all
          select 'content'::text as kind, asset.id::text as id, asset.created_at
          from public.content_public_asset asset
          where p_role = 'admin'
            and asset.repair_status = 'failed'
          order by created_at, id
          limit 2
        ) failed
      )
  )
  select
    m.task_key,
    m.item_count,
    m.oldest_at,
    coalesce(p.previews, '[]'::jsonb) as previews
  from metrics m
  left join preview_lists p on p.task_key = m.task_key;
$$;

revoke all on function public.admin_task_overview_v2(text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_task_overview_v2(text) to service_role;
