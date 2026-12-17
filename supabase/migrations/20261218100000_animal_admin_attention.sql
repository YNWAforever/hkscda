create view public.animal_admin_attention
with (security_invoker = true) as
select
  a.id, a.type, a.name, a.name_en, a.gender, a.age, a.age_en, a.status,
  a.adoption_eligible, a.sponsorship_eligible, a.retired_at, a.publication_state,
  a.image_url, a.created_at, a.updated_at, a.public_profile,
  nullif(btrim(case when d.id is null then a.description else d.body->>'description' end), '') is null
    as needs_profile,
  (
    nullif(case when d.id is null then a.image_url else d.body->>'image_url' end, '') is null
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

create index if not exists animal_publication_version_animal_revision_idx
  on public.animal_publication_version (animal_id, revision);
