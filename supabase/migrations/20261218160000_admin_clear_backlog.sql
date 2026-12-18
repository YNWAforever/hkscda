alter table public.animals
  add column if not exists photo_declined_at timestamptz;

comment on column public.animals.photo_declined_at is
  'Staff decision that this animal has no public photo. It does not change publication.';

create or replace function public.decline_animal_public_photo(p_actor uuid, p_animal uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  updated_id uuid;
  current public.animals%rowtype;
begin
  if not exists (
    select 1
    from public.admin_user a
    join auth.users u on u.id = a.auth_user_id
    where a.auth_user_id = p_actor
      and a.status = 'active'
      and a.role in ('staff', 'admin')
      and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until <= now())
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into current from public.animals where id = p_animal;
  if not found then
    return jsonb_build_object('kind', 'not_found');
  end if;
  if current.retired_at is not null or current.type not in ('cat', 'dog') then
    return jsonb_build_object('kind', 'not_eligible');
  end if;
  if nullif(current.image_url, '') is not null then
    return jsonb_build_object('kind', 'already_photographed');
  end if;
  if current.photo_declined_at is not null then
    return jsonb_build_object('kind', 'unchanged');
  end if;

  update public.animals
  set photo_declined_at = clock_timestamp(), updated_at = clock_timestamp()
  where id = p_animal
    and photo_declined_at is null
    and (image_url is null or image_url = '')
    and retired_at is null
    and type in ('cat', 'dog')
  returning id into updated_id;

  if updated_id is null then
    return jsonb_build_object('kind', 'conflict');
  end if;

  insert into public.audit_log (actor_user_id, action, entity, entity_id, detail)
  values (
    p_actor,
    'animal.photo.decline',
    'animal',
    p_animal::text,
    jsonb_build_object('publication_state', current.publication_state)
  );
  return jsonb_build_object('kind', 'declined');
end;
$$;

revoke all on function public.decline_animal_public_photo(uuid, uuid) from public, anon, authenticated;
grant execute on function public.decline_animal_public_photo(uuid, uuid) to service_role;

create or replace function public.admin_photo_backlog(p_actor uuid, p_skip uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  result jsonb;
begin
  if not exists (
    select 1
    from public.admin_user a
    join auth.users u on u.id = a.auth_user_id
    where a.auth_user_id = p_actor
      and a.status = 'active'
      and a.role in ('staff', 'admin')
      and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until <= now())
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_skip is not null and cardinality(p_skip) > 100 then
    raise exception 'invalid skip list' using errcode = '22023';
  end if;

  with candidates as (
    select a.id, a.name, a.name_en, a.type, a.publication_state, a.created_at
    from public.animals a
    where a.retired_at is null
      and a.type in ('cat', 'dog')
      and (a.image_url is null or a.image_url = '')
      and a.photo_declined_at is null
      and not exists (
        select 1 from public.animal_draft d
        where d.id = a.id and nullif(d.body->>'draft_image_path', '') is not null
      )
      and not (a.id = any(coalesce(p_skip, array[]::uuid[])))
  )
  select jsonb_build_object(
    'remaining', (select count(*) from candidates),
    'animal', (
      select jsonb_build_object(
        'id', c.id,
        'name', c.name,
        'nameEn', c.name_en,
        'type', c.type,
        'publicationState', c.publication_state,
        'createdAt', c.created_at
      )
      from candidates c
      order by c.created_at asc, c.id asc
      limit 1
    )
  ) into result;
  return result;
end;
$$;

revoke all on function public.admin_photo_backlog(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.admin_photo_backlog(uuid, uuid[]) to service_role;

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
  select 'animal_missing_photo', count(*), min(a.created_at)
  from public.animals a
  where a.retired_at is null and a.type in ('cat','dog')
    and (a.image_url is null or a.image_url='')
    and a.photo_declined_at is null
    and not exists (
      select 1 from public.animal_draft d
      where d.id = a.id and nullif(d.body->>'draft_image_path', '') is not null
    )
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

create or replace view public.animal_admin_attention
with (security_invoker = true) as
select
  a.id, a.type, a.name, a.name_en, a.gender, a.age, a.age_en, a.status,
  a.adoption_eligible, a.sponsorship_eligible, a.retired_at, a.publication_state,
  a.image_url, a.created_at, a.updated_at, a.public_profile,
  nullif(btrim(case when d.id is null then a.description else d.body->>'description' end), '') is null
    as needs_profile,
  (
    a.photo_declined_at is null
    and nullif(case when d.id is null then a.image_url else d.body->>'image_url' end, '') is null
    and nullif(d.body->>'draft_image_path', '') is null
    and not ((case when d.id is null then a.gallery else coalesce(d.body->'gallery', '[]'::jsonb) end)
      @> '[{"review_status":"approved"}]'::jsonb)
  ) as needs_photo,
  (
    a.type in ('cat', 'dog') and a.publication_state = 'published'
    and a.image_url like 'https://%' and a.image_card_framing is null
    and a.image_focal_x = 50 and a.image_focal_y = 50
  ) as needs_framing,
  (
    a.publication_state is distinct from 'published'
    or (d.id is not null and not exists (
      select 1 from public.animal_publication_version v
      where v.animal_id = a.id and v.revision = d.revision
    ))
  ) as needs_publish_review
from public.animals a
left join public.animal_draft d on d.id = a.id
where a.retired_at is null and a.status in ('available', 'fostered');

revoke all on public.animal_admin_attention from public, anon, authenticated;
grant select on public.animal_admin_attention to service_role;
