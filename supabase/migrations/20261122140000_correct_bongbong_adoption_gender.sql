-- Legacy adoption record 5434 and the linked HKSCDA story both identify BONGBONG as male.
-- The public refresh inserted the same cat with gender='female'. Match the canonical
-- identity and the incorrect value so clean databases and retries are no-ops.
with corrected as (
  update public.animals
  set gender = 'male', updated_at = statement_timestamp()
  where id = 'a87f3e00-6db0-5cd8-97a5-039a5bbe1191'::uuid
    and name = 'BONGBONG'
    and type = 'cat'
    and gender = 'female'
  returning id
)
insert into public.audit_log (actor_user_id, action, entity, entity_id, detail)
select null, 'animals.update', 'animals', id::text,
  jsonb_build_object(
    'changed', jsonb_build_object('gender', jsonb_build_object('from', 'female', 'to', 'male')),
    'reason', 'Correct the public refresh value using the original HKSCDA adoption record',
    'legacy_animal_id', 5434,
    'source_url', 'https://hkscda.com/animal/id/5434',
    'corroborating_url', 'https://hkscda.vercel.app/stories/bing-bing-bong-bong-foster',
    'story_published_at', '2026-11-21T20:27:51.527431Z'
  )
from corrected;
