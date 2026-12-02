-- In-place corrections for one existing story update or one existing photo (UX round 2, #8/#9).
--
-- Staff can already add a story update and upload a photo, but correcting a typo, a time or the
-- visibility of one update, or a photo's alt text/caption/cover, used to mean restoring a whole
-- revision (which also rewinds every other update and the article body) or re-uploading the file.
-- These two operations edit exactly one child row, inside the same version-fenced transaction that
-- already inserts the audit row and the authoring revision snapshot, so:
--   * the content version still moves by one and a stale editor is refused (no lost update),
--   * the revision history keeps a snapshot of every edit,
--   * the content item, its other updates and its photo rows are otherwise untouched,
--   * media files are never uploaded, moved or deleted (only alt/caption/cover change).
--
-- Invariants kept server side:
--   * making an update internal is refused while any of its photos is the cover, because an
--     internal update's photo may never be published as the cover (same code/message as the
--     create-media guard, mapped to the actionable `media_cover_internal` admin code).
--   * setting a photo as cover is refused for a photo attached to an internal update.
--   * there is exactly one cover: setting a cover clears the other `is_cover` flags and points
--     `content_item.cover_media_id` at the chosen photo; clearing the cover clears both.
--   * an update or photo id from another content item is not found.

create or replace function public.mutate_content_revision_with_audit(
  p_actor_user_id uuid,
  p_content_id uuid,
  p_expected_version integer,
  p_operation text,
  p_values jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  actor public.admin_user%rowtype;
  item public.content_item%rowtype;
  child_update public.story_update%rowtype;
  child_media public.content_media%rowtype;
  next_version integer;
  revision_id uuid;
  child_id uuid;
begin
  actor := private.require_content_actor(p_actor_user_id);
  select * into item from public.content_item where id = p_content_id for update;
  if not found then raise exception 'Content item not found' using errcode = 'P0002'; end if;
  if item.version is distinct from p_expected_version then raise exception 'Stale content version' using errcode = '40001'; end if;

  if (p_operation = 'edit_update' and not coalesce(p_values ?| array['kind','title','body','occurredAt','visibility'], false))
    or (p_operation = 'edit_media' and not coalesce(p_values ?| array['altText','caption','isCover'], false)) then
    raise exception 'Supply at least one editable field' using errcode = '22023';
  end if;

  if p_operation = 'archive' then
    update public.content_item set status='archived',updated_by=actor.id where id=p_content_id;
  elsif p_operation = 'save_content' then
    update public.content_item set
      slug = case when p_values ? 'slug' then p_values->>'slug' else slug end,
      type = case when p_values ? 'type' then p_values->>'type' else type end,
      title = case when p_values ? 'title' then p_values->>'title' else title end,
      subtitle = case when p_values ? 'subtitle' then p_values->>'subtitle' else subtitle end,
      summary = case when p_values ? 'summary' then p_values->>'summary' else summary end,
      body = case when p_values ? 'body' then p_values->>'body' else body end,
      cta_label = case when p_values ? 'ctaLabel' then p_values->>'ctaLabel' else cta_label end,
      cta_url = case when p_values ? 'ctaUrl' then p_values->>'ctaUrl' else cta_url end,
      seo_title = case when p_values ? 'seoTitle' then p_values->>'seoTitle' else seo_title end,
      seo_description = case when p_values ? 'seoDescription' then p_values->>'seoDescription' else seo_description end,
      og_title = case when p_values ? 'ogTitle' then p_values->>'ogTitle' else og_title end,
      og_description = case when p_values ? 'ogDescription' then p_values->>'ogDescription' else og_description end,
      cover_media_id = case when p_values ? 'coverMediaId' then (p_values->>'coverMediaId')::uuid else cover_media_id end,
      updated_by = actor.id
    where id = p_content_id;
  elsif p_operation = 'upsert_profile' then
    insert into public.rescue_story_profile (
      content_item_id, animal_type, public_status, rescue_region, rescue_date, show_on_map,
      public_map_label, public_lat, public_lng, internal_address, internal_location_notes, is_featured
    ) values (
      p_content_id, p_values->>'animalType', p_values->>'publicStatus', p_values->>'rescueRegion',
      (p_values->>'rescueDate')::date, coalesce((p_values->>'showOnMap')::boolean, false),
      p_values->>'publicMapLabel', (p_values->>'publicLat')::numeric, (p_values->>'publicLng')::numeric,
      p_values->>'internalAddress', p_values->>'internalLocationNotes',
      coalesce((p_values->>'isFeatured')::boolean, false)
    ) on conflict (content_item_id) do update set
      animal_type=excluded.animal_type, public_status=excluded.public_status,
      rescue_region=excluded.rescue_region, rescue_date=excluded.rescue_date,
      show_on_map=excluded.show_on_map, public_map_label=excluded.public_map_label,
      public_lat=excluded.public_lat, public_lng=excluded.public_lng,
      internal_address=excluded.internal_address, internal_location_notes=excluded.internal_location_notes,
      is_featured=excluded.is_featured;
  elsif p_operation = 'create_update' then
    insert into public.story_update (
      content_item_id, kind, title, body, occurred_at, visibility,
      should_generate_adopter_drafts, created_by, updated_by
    ) values (
      p_content_id, p_values->>'kind', p_values->>'title', p_values->>'body',
      (p_values->>'occurredAt')::timestamptz, p_values->>'visibility',
      coalesce((p_values->>'shouldGenerateAdopterDrafts')::boolean, false), actor.id, actor.id
    ) returning id into child_id;
  elsif p_operation = 'edit_update' then
    select * into child_update from public.story_update
      where id = (p_values->>'updateId')::uuid
        and content_item_id = p_content_id
        and is_authoring_active
      for update;
    if not found then raise exception 'Story update not found' using errcode = 'P0002'; end if;
    -- An internal update's photo is never published, so it can never stay the cover.
    if p_values ? 'visibility' and p_values->>'visibility' = 'internal' then
      if exists (
        select 1 from public.content_media media
        where media.story_update_id = child_update.id
          and media.content_item_id = p_content_id
          and (media.id = item.cover_media_id or (item.cover_media_id is null and media.is_cover))
      ) then
        raise exception 'Internal update media cannot be a cover' using errcode = '23514';
      end if;
      -- An older upload can leave its flag behind after another photo replaces it as cover.
      update public.content_media set is_cover = false, updated_at = now()
        where content_item_id = p_content_id and story_update_id = child_update.id and is_cover;
    end if;
    update public.story_update set
      kind = case when p_values ? 'kind' then p_values->>'kind' else kind end,
      title = case when p_values ? 'title' then p_values->>'title' else title end,
      body = case when p_values ? 'body' then nullif(p_values->>'body', '') else body end,
      occurred_at = case when p_values ? 'occurredAt' then (p_values->>'occurredAt')::timestamptz else occurred_at end,
      visibility = case when p_values ? 'visibility' then p_values->>'visibility' else visibility end,
      updated_by = actor.id,
      updated_at = now()
    where id = child_update.id;
    child_id := child_update.id;
  elsif p_operation = 'edit_media' then
    select * into child_media from public.content_media
      where id = (p_values->>'mediaId')::uuid
        and content_item_id = p_content_id
      for update;
    if not found then raise exception 'Media not found' using errcode = 'P0002'; end if;
    if coalesce((p_values->>'isCover')::boolean, false) then
      if child_media.story_update_id is not null and exists (
        select 1 from public.story_update update_row
        where update_row.id = child_media.story_update_id and update_row.visibility = 'internal'
      ) then
        raise exception 'Internal update media cannot be a cover' using errcode = '23514';
      end if;
      -- Exactly one cover: clear every other flag on this item before pointing the item at this photo.
      update public.content_media set is_cover = false, updated_at = now()
        where content_item_id = p_content_id and id <> child_media.id and is_cover;
      update public.content_media set
        alt_text = case when p_values ? 'altText' then p_values->>'altText' else alt_text end,
        caption = case when p_values ? 'caption' then nullif(p_values->>'caption', '') else caption end,
        is_cover = true,
        updated_at = now()
      where id = child_media.id;
      update public.content_item set cover_media_id = child_media.id where id = p_content_id;
    else
      update public.content_media set
        alt_text = case when p_values ? 'altText' then p_values->>'altText' else alt_text end,
        caption = case when p_values ? 'caption' then nullif(p_values->>'caption', '') else caption end,
        updated_at = now()
      where id = child_media.id;
      if p_values ? 'isCover' and not (p_values->>'isCover')::boolean then
        update public.content_media set is_cover = false where id = child_media.id;
        if item.cover_media_id = child_media.id then
          -- Older uploads could leave flags on former covers. Clearing the selected cover must
          -- also clear those flags, or a public reader can fall back to an old cover.
          update public.content_media set is_cover = false, updated_at = now()
            where content_item_id = p_content_id and is_cover;
          update public.content_item set cover_media_id = null where id = p_content_id;
        end if;
      end if;
    end if;
    child_id := child_media.id;
  elsif p_operation = 'create_media' then
    if p_values->>'storyUpdateId' is not null and not exists (
      select 1 from public.story_update where id=(p_values->>'storyUpdateId')::uuid
        and content_item_id=p_content_id and is_authoring_active and visibility='public'
    ) then raise exception 'Media requires an active public update belonging to this content item' using errcode='23514'; end if;
    insert into public.content_media (
      content_item_id, story_update_id, storage_bucket, storage_path, alt_text, caption, sort_order, is_cover
    ) values (
      p_content_id, (p_values->>'storyUpdateId')::uuid, p_values->>'storageBucket',
      p_values->>'storagePath', p_values->>'altText', p_values->>'caption',
      coalesce((p_values->>'sortOrder')::integer,0), coalesce((p_values->>'isCover')::boolean,false)
    ) returning id into child_id;
    if coalesce((p_values->>'isCover')::boolean,false) then
      update public.content_item set cover_media_id=child_id where id=p_content_id;
    end if;
  elsif p_operation = 'create_link' then
    insert into public.content_link (content_item_id, linked_type, linked_id, relationship)
    values (p_content_id, p_values->>'linkedType', (p_values->>'linkedId')::uuid, p_values->>'relationship')
    returning id into child_id;
  else
    raise exception 'Unsupported content mutation' using errcode = '22023';
  end if;

  next_version := item.version + 1;
  update public.content_item set version=next_version, updated_by=actor.id where id=p_content_id;
  revision_id := private.insert_content_revision(p_content_id,next_version,p_operation,actor.id);
  insert into public.audit_log(actor_user_id,action,entity,entity_id,detail)
  values(p_actor_user_id,'content.'||p_operation,'content_item',p_content_id::text,
    jsonb_build_object('expected_version',p_expected_version,'result_version',next_version,
      'revision_id',revision_id,'child_id',child_id));
  return jsonb_build_object('content_id',p_content_id,'version',next_version,'revision_id',revision_id,'child_id',child_id);
end
$$;

revoke all on function public.mutate_content_revision_with_audit(uuid,uuid,integer,text,jsonb) from public,anon,authenticated;
grant execute on function public.mutate_content_revision_with_audit(uuid,uuid,integer,text,jsonb) to service_role;
