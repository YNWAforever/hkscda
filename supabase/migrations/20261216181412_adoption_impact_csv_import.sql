alter table public.adoption_impact_months
  add column cat_count integer,
  add column dog_count integer,
  add constraint adoption_impact_species_totals check (
    (cat_count is null and dog_count is null)
    or (
      cat_count is not null and dog_count is not null
      and cat_count between 0 and 100000 and dog_count between 0 and 100000
      and cat_count + dog_count = count
    )
  );

create function public.clear_stale_adoption_impact_species()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.count <> old.count
    and new.cat_count is not distinct from old.cat_count
    and new.dog_count is not distinct from old.dog_count then
    new.cat_count := null;
    new.dog_count := null;
  end if;
  return new;
end;
$$;

revoke all on function public.clear_stale_adoption_impact_species() from public, anon, authenticated;

create trigger clear_stale_adoption_impact_species
before update of count on public.adoption_impact_months
for each row execute function public.clear_stale_adoption_impact_species();

create function public.import_adoption_impact_with_audit(p_actor_user_id uuid, p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  actor public.admin_user%rowtype;
  entry record;
  existing public.adoption_impact_months%rowtype;
  total integer;
  next_version integer;
  changed integer := 0;
begin
  actor := private.require_content_actor(p_actor_user_id);
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Invalid adoption import' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 120 then
    raise exception 'Invalid adoption import size' using errcode = '22023';
  end if;
  if (select count(distinct item->>'month') from jsonb_array_elements(p_rows) as rows(item))
    <> jsonb_array_length(p_rows) then
    raise exception 'Duplicate or missing import month' using errcode = '22023';
  end if;

  for entry in select * from jsonb_to_recordset(p_rows)
    as row_data(month date, cat_count integer, dog_count integer, expected_version integer)
    order by month
  loop
    if entry.month is null or extract(day from entry.month) <> 1
      or entry.month > (now() at time zone 'Asia/Hong_Kong')::date
      or (entry.cat_count between 0 and 100000) is not true
      or (entry.dog_count between 0 and 100000) is not true
      or entry.cat_count + entry.dog_count > 100000
      or entry.expected_version is null or entry.expected_version < 0 then
      raise exception 'Invalid adoption import row' using errcode = '22023';
    end if;

    select * into existing from public.adoption_impact_months where month = entry.month for update;
    if found and existing.cat_count = entry.cat_count and existing.dog_count = entry.dog_count then
      continue;
    end if;
    if coalesce(existing.version, 0) <> entry.expected_version then
      raise exception 'Stale adoption figure version' using errcode = '40001';
    end if;

    total := entry.cat_count + entry.dog_count;
    next_version := entry.expected_version + 1;
    if existing.month is null then
      insert into public.adoption_impact_months(month, count, cat_count, dog_count, updated_by)
      values (entry.month, total, entry.cat_count, entry.dog_count, actor.id);
    else
      update public.adoption_impact_months
      set count = total, cat_count = entry.cat_count, dog_count = entry.dog_count,
          updated_by = actor.id, version = next_version
      where month = entry.month;
    end if;
    insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
    values (p_actor_user_id, 'adoption_impact.month_import', 'adoption_impact_month', entry.month::text,
      jsonb_build_object('month', entry.month, 'previous_count', existing.count,
        'previous_cat_count', existing.cat_count, 'previous_dog_count', existing.dog_count,
        'count', total, 'cat_count', entry.cat_count, 'dog_count', entry.dog_count,
        'version', next_version, 'source', 'csv'));
    changed := changed + 1;
  end loop;
  return jsonb_build_object('changed', changed, 'unchanged', jsonb_array_length(p_rows) - changed);
end;
$$;

revoke all on function public.import_adoption_impact_with_audit(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.import_adoption_impact_with_audit(uuid, jsonb) to service_role;
