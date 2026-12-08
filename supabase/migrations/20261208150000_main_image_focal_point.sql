-- The public animal card is a fixed square. Staff choose which part of the photo
-- fills it, so every card keeps the same size while the visible crop follows the
-- animal rather than the centre of the source image.
alter table public.animals
  add column if not exists image_focal_x integer not null default 50
    check (image_focal_x between 0 and 100);
alter table public.animals
  add column if not exists image_focal_y integer not null default 50
    check (image_focal_y between 0 and 100);

grant select (image_focal_x, image_focal_y) on public.animals to anon, authenticated;

-- Same command as 20261029190000 with the two focal fields carried through the
-- save insert and the publish update. Old drafts without the fields default to centre.
create or replace function public.animal_publication_command(p_actor uuid, p_command jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k text := p_command->>'kind';
  aid uuid := coalesce((p_command->>'animal_id')::uuid, gen_random_uuid());
  d public.animal_draft%rowtype;
  pv public.animal_publication_preview%rowtype;
  v public.animal_publication_version%rowtype;
  b jsonb := p_command->'body';
  v_created boolean;
begin
  if not exists (
    select 1
    from public.admin_user a
    join auth.users u on u.id = a.auth_user_id
    where a.auth_user_id = p_actor
      and a.status = 'active'
      and a.role in ('staff', 'admin')
      and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until <= clock_timestamp())
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if k='read' then
    return jsonb_build_object(
      'kind', 'read',
      'draft', (select to_jsonb(x) from public.animal_draft x where id = aid),
      'versions', coalesce((select jsonb_agg(to_jsonb(x) order by created_at desc)
        from public.animal_publication_version x where animal_id = aid), '[]'::jsonb)
    );
  end if;

  if k='save' then
    if jsonb_typeof(b) <> 'object'
      or nullif(b->>'name', '') is null
      or b->>'type' not in ('cat', 'dog')
      or b->>'gender' not in ('male', 'female')
      or b->>'status' not in ('available', 'adopted', 'fostered')
      or b->>'publication_state' not in ('draft', 'published', 'unpublished')
      or jsonb_typeof(coalesce(b->'gallery', '[]'::jsonb)) <> 'array'
      or jsonb_array_length(coalesce(b->'gallery', '[]'::jsonb)) > 20
      or (b ? 'image_focal_x' and coalesce(b->>'image_focal_x', '') !~ '^(100|[0-9]{1,2})$')
      or (b ? 'image_focal_y' and coalesce(b->>'image_focal_y', '') !~ '^(100|[0-9]{1,2})$')
      or exists (
        select 1
        from jsonb_array_elements(coalesce(b->'gallery', '[]'::jsonb)) g
        where g->>'review_status' not in ('pending', 'approved', 'rejected')
          or (g->>'focal_x')::int not between 0 and 100
          or (g->>'focal_y')::int not between 0 and 100
          or nullif(btrim(g->>'source'), '') is null
          or nullif(btrim(g->>'alt_zh'), '') is null
          or ((g->>'url') is null and (g->>'draft_path') is null)
      )
    then
      raise exception 'invalid animal draft' using errcode = '22023';
    end if;

    insert into public.animals(
      id, type, name, name_en, gender, age, age_en, description, description_en,
      notes, notes_en, status, image_url, image_focal_x, image_focal_y,
      adoption_eligible, sponsorship_eligible, publication_state, public_profile
    ) values (
      aid, b->>'type', b->>'name', b->>'name_en', b->>'gender', b->>'age', b->>'age_en',
      b->>'description', b->>'description_en', b->>'notes', b->>'notes_en', b->>'status',
      b->>'image_url', coalesce((b->>'image_focal_x')::int, 50),
      coalesce((b->>'image_focal_y')::int, 50),
      coalesce((b->>'adoption_eligible')::boolean, false),
      coalesce((b->>'sponsorship_eligible')::boolean, false), 'draft', b->'public_profile'
    ) on conflict (id) do nothing;
    v_created := found;

    select * into d from public.animal_draft where id=aid for update;
    if found and d.revision <> (p_command->>'expected_revision')::bigint then
      return jsonb_build_object('kind', 'conflict');
    end if;
    insert into public.animal_draft(id, body, revision, updated_by)
    values (aid, b, 1, p_actor)
    on conflict (id) do update set
      body = excluded.body,
      revision = animal_draft.revision + 1,
      updated_by = p_actor,
      updated_at = clock_timestamp()
    returning * into d;
    insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
    values (
      p_actor, 'animal.draft.save', 'animal', aid::text,
      jsonb_build_object('revision', d.revision, 'created', v_created)
    );
    return jsonb_build_object('kind', 'saved', 'animal_id', aid, 'revision', d.revision);
  end if;

  select * into d from public.animal_draft where id=aid for update;
  if not found then return jsonb_build_object('kind', 'not_found'); end if;

  if k='preview' then
    insert into public.animal_publication_preview(animal_id, draft_revision, body, created_by)
    values (aid, d.revision, d.body, p_actor)
    returning * into pv;
    return jsonb_build_object(
      'kind', 'preview', 'preview_id', pv.id, 'revision', d.revision, 'body', d.body
    );
  end if;

  if k='copy' then
    if coalesce(jsonb_typeof(p_command->'expected_revision'), '') <> 'number'
      or p_command->>'expected_revision' !~ '^[0-9]+$'
    then
      raise exception 'invalid animal draft' using errcode = '22023';
    end if;
    if d.revision <> (p_command->>'expected_revision')::bigint then
      return jsonb_build_object('kind', 'conflict');
    end if;
    select * into v
    from public.animal_publication_version
    where id = (p_command->>'version_id')::uuid and animal_id = aid;
    if not found then return jsonb_build_object('kind', 'not_found'); end if;
    update public.animal_draft
      set body = v.body, revision = revision + 1, updated_by = p_actor, updated_at = clock_timestamp()
      where id = aid
      returning * into d;
    insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
    values (
      p_actor, 'animal.draft.copy', 'animal', aid::text,
      jsonb_build_object(
        'version_id', v.id, 'version_revision', v.revision, 'revision', d.revision
      )
    );
    return jsonb_build_object('kind', 'copied', 'revision', d.revision);
  end if;

  if k='publish' then
    select * into pv
    from public.animal_publication_preview
    where id = (p_command->>'preview_id')::uuid
      and animal_id = aid
      and created_by = p_actor
      and expires_at > clock_timestamp();
    if not found or pv.draft_revision <> d.revision then
      return jsonb_build_object('kind', 'conflict');
    end if;
    b := case
      when nullif(p_command->>'published_image_url', '') is not null
        then jsonb_set(pv.body, '{image_url}', to_jsonb(p_command->>'published_image_url'))
      else pv.body
    end;
    if p_command ? 'publication_gallery' then
      b := jsonb_set(b, '{gallery}', p_command->'publication_gallery');
    end if;
    update public.animals set
      type = b->>'type',
      name = b->>'name',
      name_en = nullif(b->>'name_en', ''),
      gender = b->>'gender',
      age = b->>'age',
      age_en = nullif(b->>'age_en', ''),
      description = nullif(b->>'description', ''),
      description_en = nullif(b->>'description_en', ''),
      notes = nullif(b->>'notes', ''),
      notes_en = nullif(b->>'notes_en', ''),
      status = b->>'status',
      image_url = nullif(b->>'image_url', ''),
      image_focal_x = coalesce((b->>'image_focal_x')::int, 50),
      image_focal_y = coalesce((b->>'image_focal_y')::int, 50),
      adoption_eligible = (b->>'adoption_eligible')::boolean,
      sponsorship_eligible = (b->>'sponsorship_eligible')::boolean,
      publication_state = b->>'publication_state',
      public_profile = b->'public_profile',
      gallery = coalesce(p_command->'published_gallery', '[]'::jsonb),
      updated_at = clock_timestamp()
    where id = aid;
    insert into public.animal_publication_version(animal_id, body, revision, published_by, reason)
    values (aid, b, d.revision, p_actor, p_command->>'reason')
    returning * into v;
    delete from public.animal_publication_preview where animal_id = aid;
    insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
    values (
      p_actor, 'animal.publish', 'animal', aid::text,
      jsonb_build_object('version_id', v.id, 'revision', d.revision)
    );
    return jsonb_build_object('kind', 'published', 'version_id', v.id);
  end if;

  raise exception 'invalid command' using errcode = '22023';
end
$$;

revoke all on function public.animal_publication_command(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.animal_publication_command(uuid, jsonb) to service_role;

-- The card and detail projections carry the crop position, so the public page can
-- apply it with object-position without another read.
create or replace function public.public_animal_listing_page(p_filters jsonb)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  purpose text := p_filters->>'purpose';
  species text := p_filters->>'species';
  age_band text := coalesce(p_filters->>'ageBand', 'all');
  sort_order text := coalesce(p_filters->>'sort', 'newest');
  gender_filter text := coalesce(p_filters->>'gender', 'all');
  neutered_filter text := coalesce(p_filters->>'neutered', 'all');
  suitability_filter text := coalesce(p_filters->>'suitability', 'all');
  has_photo boolean := coalesce((p_filters->>'hasPhoto')::boolean, false);
  search_term text := lower(btrim(coalesce(p_filters->>'query', '')));
  requested_page integer := coalesce((p_filters->>'page')::integer, 1);
  page_size integer := coalesce((p_filters->>'pageSize')::integer, 16);
  hk_today date := (now() at time zone 'Asia/Hong_Kong')::date;
  result jsonb;
begin
  if jsonb_typeof(p_filters) is distinct from 'object'
    or purpose is null or purpose not in ('adoption', 'sponsorship')
    or (purpose = 'adoption' and (species is null or species not in ('cat', 'dog')))
    or (purpose = 'sponsorship' and species is not null)
    or age_band not in ('all', 'bb', 'adult', 'senior')
    or sort_order not in ('newest', 'oldest')
    or gender_filter not in ('all', 'male', 'female')
    or neutered_filter not in ('all', 'yes', 'no', 'unknown')
    or suitability_filter not in ('all', 'newbie', 'experienced', 'unknown')
    or length(search_term) > 80
    or requested_page not between 1 and 10000
    or page_size not between 1 and 48
    or exists (
      select 1 from jsonb_object_keys(p_filters) key
      where key not in ('purpose', 'species', 'ageBand', 'gender', 'neutered',
        'suitability', 'hasPhoto', 'query', 'sort', 'page', 'pageSize')
    )
  then
    raise exception 'Invalid public listing filters' using errcode = '22023';
  end if;

  with eligible as (
    select a.id, a.created_at, a.updated_at
    from public.animals a
    cross join lateral (select (a.public_profile->>'birthday')::date as birthday) birth
    cross join lateral (select case
      when birth.birthday is null then a.public_age_band
      when birth.birthday > hk_today then 'unknown'
      when extract(year from age(hk_today, birth.birthday)) < 1 then 'bb'
      when extract(year from age(hk_today, birth.birthday)) < 8 then 'adult'
      else 'senior' end as band) normalized
    where a.publication_state = 'published'
      and a.status in ('available', 'fostered') and a.retired_at is null
      and ((purpose = 'adoption' and a.adoption_eligible and a.type = species)
        or (purpose = 'sponsorship' and a.sponsorship_eligible))
      and (age_band = 'all' or normalized.band = age_band)
      and (gender_filter = 'all' or a.gender = gender_filter)
      and (not has_photo or nullif(btrim(a.image_url), '') is not null)
      and (search_term = '' or strpos(lower(a.name), search_term) > 0
        or strpos(lower(coalesce(a.name_en, '')), search_term) > 0
        or strpos(lower(coalesce(a.public_profile->>'code', '')), search_term) > 0)
      and (neutered_filter = 'all'
        or (neutered_filter = 'unknown' and a.public_profile->>'neutered' is null)
        or (neutered_filter = 'yes' and a.public_profile->>'neutered' = 'true')
        or (neutered_filter = 'no' and a.public_profile->>'neutered' = 'false'))
      and (suitability_filter = 'all'
        or (suitability_filter = 'unknown' and a.public_profile->>'suitability' is null)
        or a.public_profile->>'suitability' = suitability_filter)
  ), page_ids as (
    select id, created_at, updated_at from eligible
    order by case when sort_order = 'newest' then greatest(created_at, updated_at) end desc,
      case when sort_order = 'oldest' then created_at end asc, id
    limit page_size offset (requested_page - 1) * page_size
  )
  select jsonb_build_object(
    'total', (select count(*) from eligible),
    'page', requested_page,
    'items', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', a.id, 'type', a.type, 'name', a.name, 'name_en', a.name_en,
          'gender', a.gender, 'age', a.age, 'age_en', a.age_en,
          'description', null, 'description_en', null,
          'status', a.status, 'adoption_eligible', a.adoption_eligible,
          'sponsorship_eligible', a.sponsorship_eligible, 'retired_at', null,
          'publication_state', a.publication_state, 'image_url', a.image_url,
          'image_focal_x', a.image_focal_x, 'image_focal_y', a.image_focal_y,
          'created_at', a.created_at, 'updated_at', a.updated_at,
          'public_profile', jsonb_build_object(
            'code', a.public_profile->>'code', 'birthday', a.public_profile->>'birthday',
            'neutered', a.public_profile->'neutered',
            'suitability', a.public_profile->>'suitability',
            'personality', left(a.public_profile->>'personality', 200),
            'health', left(a.public_profile->>'health', 200),
            'sponsorUse', left(a.public_profile->>'sponsorUse', 200),
            'recentProgress', left(a.public_profile->>'recentProgress', 200))
        )
        order by case when sort_order = 'newest'
          then greatest(page_ids.created_at, page_ids.updated_at) end desc,
          case when sort_order = 'oldest' then page_ids.created_at end asc, page_ids.id
      )
      from page_ids join public.animals a on a.id = page_ids.id
    ), '[]'::jsonb)
  ) into result;
  return result;
end
$$;

revoke all on function public.public_animal_listing_page(jsonb) from public, anon, authenticated;
grant execute on function public.public_animal_listing_page(jsonb) to anon, authenticated, service_role;
