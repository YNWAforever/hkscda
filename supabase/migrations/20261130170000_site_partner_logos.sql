-- Partner logos on the public home page.
--
-- The home page used to hard-code the seven logos in
-- `src/components/site/home/PartnerLogos.tsx`, so changing one needed a code change and a
-- deploy. The list now lives here and is edited in the admin back office. Logos are images
-- in the existing public `content-media` bucket (image/jpeg, image/png, image/webp), under
-- the `partners/` prefix; only the object path is stored, so the public URL is derived.
--
-- Reads are service-role only and go through the public server function, matching every
-- other public content read. Writes go through one audited command so a mutation and its
-- audit row commit together.

create table public.site_partner_logo (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  image_path text not null unique check (image_path ~ '^partners/[A-Za-z0-9._-]{1,120}$'),
  width integer not null check (width between 16 and 2000),
  height integer not null check (height between 16 and 2000),
  sort_order integer not null default 0 check (sort_order >= 0),
  is_active boolean not null default true,
  created_by uuid references public.admin_user(id) on delete set null,
  updated_by uuid references public.admin_user(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index site_partner_logo_public_idx
  on public.site_partner_logo (is_active, sort_order);

alter table public.site_partner_logo enable row level security;

grant select, insert, update, delete on public.site_partner_logo to service_role;
revoke all on public.site_partner_logo from public, anon, authenticated;

drop trigger if exists set_updated_at on public.site_partner_logo;
create trigger set_updated_at before update on public.site_partner_logo
  for each row execute function public.set_updated_at();

create or replace function public.mutate_site_partner_logo_with_audit(
  p_actor_user_id uuid,
  p_operation text,
  p_id uuid,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor public.admin_user%rowtype;
  v_row public.site_partner_logo%rowtype;
  v_name text;
  v_path text;
  v_width integer;
  v_height integer;
  v_order integer;
  v_active boolean;
  v_ids uuid[];
  v_id uuid;
  v_position integer;
  v_action text;
begin
  select * into v_actor
  from public.admin_user
  where auth_user_id = p_actor_user_id
    and status = 'active'
    and role in ('staff', 'admin');
  if not found then
    raise exception 'partner_logo_admin_required' using errcode = '42501';
  end if;

  if p_operation = 'upsert' then
    v_name := nullif(pg_catalog.btrim(p_payload ->> 'name'), '');
    v_path := nullif(pg_catalog.btrim(p_payload ->> 'imagePath'), '');
    v_width := (p_payload ->> 'width')::integer;
    v_height := (p_payload ->> 'height')::integer;
    v_order := coalesce((p_payload ->> 'sortOrder')::integer, 0);
    v_active := coalesce((p_payload ->> 'isActive')::boolean, true);
    if v_name is null or pg_catalog.char_length(v_name) > 120 then
      raise exception 'invalid_partner_logo_name' using errcode = '22023';
    end if;
    if v_path is null or v_path !~ '^partners/[A-Za-z0-9._-]{1,120}$' then
      raise exception 'invalid_partner_logo_path' using errcode = '22023';
    end if;
    if v_width is null or v_width not between 16 and 2000
       or v_height is null or v_height not between 16 and 2000 then
      raise exception 'invalid_partner_logo_size' using errcode = '22023';
    end if;
    if v_order < 0 then
      raise exception 'invalid_partner_logo_order' using errcode = '22023';
    end if;

    if p_id is null then
      insert into public.site_partner_logo(
        name, image_path, width, height, sort_order, is_active, created_by, updated_by
      )
      values (v_name, v_path, v_width, v_height, v_order, v_active, v_actor.id, v_actor.id)
      returning * into v_row;
      v_action := 'site_partner_logo.create';
    else
      update public.site_partner_logo
      set name = v_name,
          image_path = v_path,
          width = v_width,
          height = v_height,
          sort_order = v_order,
          is_active = v_active,
          updated_by = v_actor.id
      where id = p_id
      returning * into v_row;
      if not found then
        raise exception 'partner_logo_not_found' using errcode = 'P0002';
      end if;
      v_action := 'site_partner_logo.update';
    end if;
  elsif p_operation in ('activate', 'deactivate') then
    update public.site_partner_logo
    set is_active = (p_operation = 'activate'),
        updated_by = v_actor.id
    where id = p_id
    returning * into v_row;
    if not found then
      raise exception 'partner_logo_not_found' using errcode = 'P0002';
    end if;
    v_action := 'site_partner_logo.' || p_operation;
  elsif p_operation = 'delete' then
    delete from public.site_partner_logo where id = p_id returning * into v_row;
    if not found then
      raise exception 'partner_logo_not_found' using errcode = 'P0002';
    end if;
    v_action := 'site_partner_logo.delete';
  elsif p_operation = 'reorder' then
    if pg_catalog.jsonb_typeof(p_payload -> 'ids') is distinct from 'array' then
      raise exception 'invalid_partner_logo_order' using errcode = '22023';
    end if;
    v_position := 0;
    v_ids := '{}'::uuid[];
    for v_id in
      select element::uuid
      from pg_catalog.jsonb_array_elements_text(p_payload -> 'ids') as element
    loop
      update public.site_partner_logo
      set sort_order = v_position,
          updated_by = v_actor.id
      where id = v_id;
      if not found then
        raise exception 'partner_logo_not_found' using errcode = 'P0002';
      end if;
      v_position := v_position + 1;
      v_ids := v_ids || v_id;
    end loop;
    if v_position = 0 then
      raise exception 'invalid_partner_logo_order' using errcode = '22023';
    end if;
    v_action := 'site_partner_logo.reorder';
    insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
    values (v_actor.auth_user_id, v_action, 'site_partner_logo', null,
      pg_catalog.jsonb_build_object('ids', to_jsonb(v_ids)));
    return pg_catalog.jsonb_build_object('ids', to_jsonb(v_ids));
  else
    raise exception 'invalid_partner_logo_operation' using errcode = '22023';
  end if;

  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  values (v_actor.auth_user_id, v_action, 'site_partner_logo', v_row.id::text,
    pg_catalog.jsonb_build_object(
      'name', v_row.name,
      'imagePath', v_row.image_path,
      'sortOrder', v_row.sort_order,
      'isActive', v_row.is_active
    ));

  return pg_catalog.to_jsonb(v_row);
end;
$$;

revoke all on function public.mutate_site_partner_logo_with_audit(uuid, text, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.mutate_site_partner_logo_with_audit(uuid, text, uuid, jsonb)
  to service_role;
