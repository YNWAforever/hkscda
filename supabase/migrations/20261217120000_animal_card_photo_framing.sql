alter table public.animals
  add column image_card_framing jsonb,
  add column image_card_framing_batch_id uuid;
grant select (image_card_framing) on public.animals to anon, authenticated;

create table public.animal_photo_framing_batches (
  id uuid primary key,
  actor_user_id uuid not null,
  items jsonb not null,
  item_count integer generated always as (jsonb_array_length(items)) stored,
  previous jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
alter table public.animal_photo_framing_batches enable row level security;
revoke all on public.animal_photo_framing_batches from public, anon, authenticated;
grant select, insert, update on public.animal_photo_framing_batches to service_role;

create function private.valid_animal_card_framing(p_framing jsonb)
returns boolean language plpgsql immutable set search_path = public, pg_temp as $$
declare
  review_key text;
  side integer;
  crop_width integer;
  crop_height integer;
begin
  if p_framing = '{"mode":"fit"}'::jsonb then return true; end if;
  if jsonb_typeof(p_framing) is distinct from 'object'
    or p_framing->>'mode' is distinct from 'crop' then return false; end if;
  if (select count(*) from jsonb_object_keys(p_framing)) <> 6 then return false; end if;
  foreach review_key in array array['sourceWidth','sourceHeight','left','top','side'] loop
    if jsonb_typeof(p_framing->review_key) is distinct from 'number'
      or (p_framing->>review_key) !~ '^\d{1,5}$'
      or (p_framing->>review_key)::integer > 20000 then return false; end if;
  end loop;
  side := (p_framing->>'side')::integer;
  crop_width := (p_framing->>'sourceWidth')::integer;
  crop_height := (p_framing->>'sourceHeight')::integer;
  return side > 0
    and side + (p_framing->>'left')::integer <= crop_width
    and side + (p_framing->>'top')::integer <= crop_height
    and side * 3 >= least(crop_width, crop_height);
end;
$$;
revoke all on function private.valid_animal_card_framing(jsonb) from public, anon, authenticated;
grant execute on function private.valid_animal_card_framing(jsonb) to service_role;

create function public.reset_animal_card_framing_after_manual_edit()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.image_url is distinct from old.image_url
    or new.image_focal_x is distinct from old.image_focal_x
    or new.image_focal_y is distinct from old.image_focal_y then
    new.image_card_framing := null;
    new.image_card_framing_batch_id := null;
  end if;
  return new;
end;
$$;
revoke all on function public.reset_animal_card_framing_after_manual_edit() from public, anon, authenticated;
create trigger reset_animal_card_framing_after_manual_edit
before update of image_url, image_focal_x, image_focal_y on public.animals
for each row execute function public.reset_animal_card_framing_after_manual_edit();

create function public.approve_animal_card_framing_with_audit(p_actor uuid, p_batch uuid, p_items jsonb)
returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  batch public.animal_photo_framing_batches%rowtype;
  animal public.animals%rowtype;
  entry record;
  previous_items jsonb := '[]'::jsonb;
begin
  perform private.require_content_actor(p_actor);
  if p_batch is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Invalid photo batch' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 48 or
    (select count(distinct (value->>'animalId')::uuid) from jsonb_array_elements(p_items))
      <> jsonb_array_length(p_items) then
    raise exception 'Invalid photo batch items' using errcode = '22023';
  end if;
  insert into public.animal_photo_framing_batches(id, actor_user_id, items)
  values (p_batch, p_actor, p_items) on conflict (id) do nothing;
  if not found then
    select * into batch from public.animal_photo_framing_batches where id = p_batch for update;
    if batch.actor_user_id <> p_actor or batch.items <> p_items or batch.undone_at is not null then
      raise exception 'Photo batch changed' using errcode = '40001';
    end if;
    return jsonb_build_object('id', p_batch, 'count', jsonb_array_length(batch.items));
  end if;

  for entry in select * from jsonb_to_recordset(p_items)
    as item("animalId" uuid, source text, framing jsonb, "expectedBatchId" uuid)
    order by "animalId"
  loop
    if not private.valid_animal_card_framing(entry.framing) then
      raise exception 'Invalid photo framing' using errcode = '22023';
    end if;
    select * into animal from public.animals where id = entry."animalId" for update;
    if not found or animal.retired_at is not null or animal.publication_state <> 'published'
      or animal.type not in ('cat','dog')
      or animal.image_url is null or animal.image_url is distinct from entry.source
      or animal.image_focal_x <> 50 or animal.image_focal_y <> 50
      or animal.image_card_framing_batch_id is distinct from entry."expectedBatchId" then
      raise exception 'Photo changed since preview' using errcode = '40001';
    end if;
    previous_items := previous_items || jsonb_build_array(jsonb_build_object(
      'animalId', animal.id, 'source', animal.image_url, 'framing', animal.image_card_framing,
      'batchId', animal.image_card_framing_batch_id));
    update public.animals set image_card_framing = entry.framing, image_card_framing_batch_id = p_batch
    where id = animal.id;
  end loop;
  update public.animal_photo_framing_batches set previous = previous_items where id = p_batch;
  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  values (p_actor, 'animal.card_framing.approve', 'animal_photo_framing_batch', p_batch::text,
    jsonb_build_object('animals', jsonb_array_length(p_items)));
  return jsonb_build_object('id', p_batch, 'count', jsonb_array_length(p_items));
end;
$$;

create function public.undo_animal_card_framing_with_audit(p_actor uuid, p_batch uuid)
returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  batch public.animal_photo_framing_batches%rowtype;
  entry record;
begin
  perform private.require_content_actor(p_actor);
  select * into batch from public.animal_photo_framing_batches where id = p_batch for update;
  if not found then raise exception 'Photo batch not found' using errcode = 'P0002'; end if;
  if batch.undone_at is null then
    for entry in select * from jsonb_to_recordset(batch.previous)
      as item("animalId" uuid, source text, framing jsonb, "batchId" uuid)
      order by "animalId"
    loop
      update public.animals
        set image_card_framing = nullif(entry.framing, 'null'::jsonb),
            image_card_framing_batch_id = entry."batchId"
      where id = entry."animalId" and image_url = entry.source
        and image_card_framing_batch_id = p_batch;
      if not found then
        raise exception 'Photo changed since batch approval' using errcode = '40001';
      end if;
    end loop;
    update public.animal_photo_framing_batches set undone_at = now() where id = p_batch;
    insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
    values (p_actor, 'animal.card_framing.undo', 'animal_photo_framing_batch', p_batch::text,
      jsonb_build_object('animals', jsonb_array_length(batch.items)));
  end if;
  return jsonb_build_object('id', p_batch, 'count', jsonb_array_length(batch.items));
end;
$$;

revoke all on function public.approve_animal_card_framing_with_audit(uuid, uuid, jsonb)
  from public, anon, authenticated;
revoke all on function public.undo_animal_card_framing_with_audit(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.approve_animal_card_framing_with_audit(uuid, uuid, jsonb) to service_role;
grant execute on function public.undo_animal_card_framing_with_audit(uuid, uuid) to service_role;

create function public.public_animal_listing_page_with_framing(p_filters jsonb)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  with base as materialized (
    select public.public_animal_listing_page(p_filters) as page
  )
  select jsonb_set(page, '{items}', coalesce(
    (select jsonb_agg(
      case when animal.image_card_framing is null then row.item
        else row.item || jsonb_build_object('image_card_framing', animal.image_card_framing) end
      order by row.ordinality)
    from jsonb_array_elements(page->'items') with ordinality as row(item, ordinality)
    left join public.animals animal on animal.id = (row.item->>'id')::uuid),
  '[]'::jsonb))
  from base;
$$;
revoke all on function public.public_animal_listing_page_with_framing(jsonb)
  from public, anon, authenticated;
grant execute on function public.public_animal_listing_page_with_framing(jsonb)
  to anon, authenticated, service_role;
