-- Verified monthly adoption figures supplied by the association. The public report
-- uses a row for the month it covers and marks that month as association-provided;
-- the lifetime total stays the count of successful_adoption rows, so a manual figure
-- cannot be counted twice.
create table if not exists public.adoption_impact_months (
  month date primary key,
  count integer not null check (count between 0 and 100000),
  version integer not null default 1 check (version > 0),
  updated_by uuid references public.admin_user(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint adoption_impact_months_first_of_month check (extract(day from month) = 1)
);

alter table public.adoption_impact_months enable row level security;
grant select, insert, update, delete on public.adoption_impact_months to service_role;
revoke all on public.adoption_impact_months from anon, authenticated;

drop trigger if exists set_updated_at on public.adoption_impact_months;
create trigger set_updated_at
  before update on public.adoption_impact_months
  for each row execute function public.set_updated_at();

create or replace function public.upsert_adoption_impact_month_with_audit(
  p_actor_user_id uuid,
  p_month date,
  p_count integer,
  p_expected_version integer
) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp
as $$
declare
  actor public.admin_user%rowtype;
  existing public.adoption_impact_months%rowtype;
  next_version integer;
begin
  actor := private.require_content_actor(p_actor_user_id);
  if p_month is null or extract(day from p_month) <> 1 then
    raise exception 'An adoption figure month must be the first day of a month'
      using errcode = '22023';
  end if;
  if p_month > (now() at time zone 'Asia/Hong_Kong')::date then
    raise exception 'Future adoption figures are not accepted' using errcode = '22023';
  end if;
  if p_count is null or p_count < 0 or p_count > 100000 then
    raise exception 'Adoption figure is out of range' using errcode = '22023';
  end if;

  select * into existing from public.adoption_impact_months where month = p_month for update;
  if found then
    if existing.version <> p_expected_version then
      raise exception 'Stale adoption figure version' using errcode = '40001';
    end if;
    next_version := existing.version + 1;
    update public.adoption_impact_months
      set count = p_count, version = next_version, updated_by = actor.id
      where month = p_month;
  else
    if p_expected_version <> 0 then
      raise exception 'Adoption figure not found' using errcode = 'P0002';
    end if;
    next_version := 1;
    insert into public.adoption_impact_months(month, count, version, updated_by)
    values (p_month, p_count, next_version, actor.id);
  end if;

  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  values (
    p_actor_user_id,
    'adoption_impact.month_update',
    'adoption_impact_month',
    p_month::text,
    jsonb_build_object(
      'month', p_month,
      'previous_count', case when existing.month is null then null else existing.count end,
      'count', p_count,
      'version', next_version
    )
  );

  return jsonb_build_object('month', p_month, 'count', p_count, 'version', next_version);
end
$$;

revoke all on function public.upsert_adoption_impact_month_with_audit(uuid,date,integer,integer)
  from public, anon, authenticated;
grant execute on function public.upsert_adoption_impact_month_with_audit(uuid,date,integer,integer)
  to service_role;

create or replace function public.delete_adoption_impact_month_with_audit(
  p_actor_user_id uuid,
  p_month date,
  p_expected_version integer
) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp
as $$
declare
  actor public.admin_user%rowtype;
  existing public.adoption_impact_months%rowtype;
begin
  actor := private.require_content_actor(p_actor_user_id);
  if p_month is null or extract(day from p_month) <> 1 then
    raise exception 'An adoption figure month must be the first day of a month'
      using errcode = '22023';
  end if;

  select * into existing from public.adoption_impact_months where month = p_month for update;
  if not found then
    raise exception 'Adoption figure not found' using errcode = 'P0002';
  end if;
  if existing.version <> p_expected_version then
    raise exception 'Stale adoption figure version' using errcode = '40001';
  end if;

  delete from public.adoption_impact_months where month = p_month;

  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  values (
    p_actor_user_id,
    'adoption_impact.month_delete',
    'adoption_impact_month',
    p_month::text,
    jsonb_build_object(
      'month', p_month,
      'previous_count', existing.count,
      'version', existing.version
    )
  );

  return jsonb_build_object('month', p_month, 'version', existing.version);
end
$$;

revoke all on function public.delete_adoption_impact_month_with_audit(uuid,date,integer)
  from public, anon, authenticated;
grant execute on function public.delete_adoption_impact_month_with_audit(uuid,date,integer)
  to service_role;
