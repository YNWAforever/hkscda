-- Sprint 15B: personal Today reminder deferral for non-urgent assigned adoption follow-ups.
-- A deferral only hides the reminder from the assignee's personal work list. It never changes
-- the follow-up record, due date, priority, status, owner, queue membership or coverage counts.

create table if not exists public.admin_work_deferral (
  actor_user_id uuid not null references auth.users(id) on delete cascade,
  item_kind text not null check (item_kind in ('adoption_followup')),
  item_id uuid not null,
  deferred_until timestamptz not null,
  reason text not null check (pg_catalog.char_length(pg_catalog.btrim(reason)) between 1 and 500),
  returned_at timestamptz,
  returned_reason text,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  primary key (actor_user_id, item_kind, item_id),
  check ((returned_at is null) = (returned_reason is null)),
  check (
    returned_reason is null
    or returned_reason in (
      'completed',
      'closed',
      'case_closed',
      'reassigned',
      'priority_changed',
      'due_changed',
      'expired',
      'due_soon',
      'overdue'
    )
  )
);

create index if not exists admin_work_deferral_item_idx
  on public.admin_work_deferral (item_kind, item_id)
  where returned_at is null;

create index if not exists admin_work_deferral_until_idx
  on public.admin_work_deferral (actor_user_id, deferred_until)
  where returned_at is null;

alter table public.admin_work_deferral enable row level security;
revoke all on table public.admin_work_deferral from public, anon, authenticated, service_role;
grant select on table public.admin_work_deferral to service_role;

-- Updating a follow-up's assignment, completion, status, priority or due date invalidates any
-- active personal reminder. The row is kept briefly with a reason so the assignee can be told
-- why it returned; restoring or setting it again clears that marker.
create or replace function private.return_followup_deferrals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_reason text := null;
  v_status public.coordinator_status%rowtype;
begin
  if new.completed_at is distinct from old.completed_at and new.completed_at is not null then
    v_reason := 'completed';
  elsif new.assigned_to is distinct from old.assigned_to then
    v_reason := 'reassigned';
  elsif new.status_id is distinct from old.status_id then
    select * into v_status from public.coordinator_status where id = new.status_id;
    if not found
      or v_status.category <> 'followup'
      or not v_status.is_active
      or v_status.is_closing
      or v_status.is_final
    then
      v_reason := 'closed';
    end if;
  end if;

  if v_reason is null and new.priority is distinct from old.priority then
    v_reason := 'priority_changed';
  end if;

  if v_reason is null and new.due_at is distinct from old.due_at then
    if new.due_at is not null and new.due_at <= pg_catalog.now() then
      v_reason := 'overdue';
    elsif new.due_at is not null and new.due_at <= pg_catalog.now() + interval '24 hours' then
      v_reason := 'due_soon';
    else
      v_reason := 'due_changed';
    end if;
  end if;

  if v_reason is not null then
    update public.admin_work_deferral
    set returned_at = pg_catalog.now(),
        returned_reason = v_reason,
        updated_at = pg_catalog.now()
    where item_kind = 'adoption_followup'
      and item_id = new.id
      and returned_at is null;
  end if;
  return new;
end;
$function$;

revoke all on function private.return_followup_deferrals()
  from public, anon, authenticated, service_role;

drop trigger if exists adoption_followup_return_deferrals on public.adoption_followup;
create trigger adoption_followup_return_deferrals
after update on public.adoption_followup
for each row execute function private.return_followup_deferrals();

create or replace function private.return_case_deferrals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.closed_at is distinct from old.closed_at and new.closed_at is not null then
    update public.admin_work_deferral d
    set returned_at = pg_catalog.now(),
        returned_reason = 'case_closed',
        updated_at = pg_catalog.now()
    from public.adoption_followup f
    where f.adoption_case_id = new.id
      and d.item_kind = 'adoption_followup'
      and d.item_id = f.id
      and d.returned_at is null;
  end if;
  return new;
end;
$function$;

revoke all on function private.return_case_deferrals()
  from public, anon, authenticated, service_role;

drop trigger if exists adoption_case_return_deferrals on public.adoption_case;
create trigger adoption_case_return_deferrals
after update on public.adoption_case
for each row execute function private.return_case_deferrals();

create or replace function private.delete_followup_deferrals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  delete from public.admin_work_deferral
  where item_kind = 'adoption_followup' and item_id = old.id;
  return old;
end;
$function$;

revoke all on function private.delete_followup_deferrals()
  from public, anon, authenticated, service_role;

drop trigger if exists adoption_followup_delete_deferrals on public.adoption_followup;
create trigger adoption_followup_delete_deferrals
after delete on public.adoption_followup
for each row execute function private.delete_followup_deferrals();

create or replace function public.set_admin_work_deferral(
  p_actor uuid,
  p_item uuid,
  p_until timestamptz,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor public.admin_user%rowtype;
  v_followup public.adoption_followup%rowtype;
  v_status public.coordinator_status%rowtype;
  v_case public.adoption_case%rowtype;
  v_existing public.admin_work_deferral%rowtype;
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_before jsonb := null;
  v_today_hk date := pg_catalog.timezone('Asia/Hong_Kong', pg_catalog.now())::date;
  v_until_date date;
begin
  select a.* into actor
  from public.admin_user a
  join auth.users u on u.id = a.auth_user_id
  where a.auth_user_id = p_actor
    and a.status = 'active'
    and a.role in ('staff', 'admin')
    and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until <= pg_catalog.now())
  for share of a;
  if not found then
    raise exception 'Active adoption staff required' using errcode = '42501';
  end if;
  if p_item is null then
    raise exception 'Invalid follow-up' using errcode = '22023';
  end if;

  -- Clearing only ever deletes the actor's own reminder. It succeeds even when the follow-up
  -- has since been completed, closed, reassigned or automatically returned.
  if p_until is null then
    select * into v_existing
    from public.admin_work_deferral
    where actor_user_id = p_actor
      and item_kind = 'adoption_followup'
      and item_id = p_item
    for update;
    if not found then
      return pg_catalog.jsonb_build_object(
        'itemId', p_item,
        'deferred', false,
        'cleared', false
      );
    end if;
    v_before := pg_catalog.jsonb_build_object(
      'deferredUntil', v_existing.deferred_until,
      'reason', v_existing.reason,
      'returnedAt', v_existing.returned_at,
      'returnedReason', v_existing.returned_reason
    );
    delete from public.admin_work_deferral
    where actor_user_id = p_actor
      and item_kind = 'adoption_followup'
      and item_id = p_item;
    insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
    values (
      p_actor,
      'admin_work_deferral.cleared',
      'adoption_followup',
      p_item::text,
      pg_catalog.jsonb_build_object('before', v_before)
    );
    return pg_catalog.jsonb_build_object(
      'itemId', p_item,
      'deferred', false,
      'cleared', true
    );
  end if;

  v_until_date := pg_catalog.timezone('Asia/Hong_Kong', p_until)::date;
  if p_until <= pg_catalog.now()
    or v_until_date < v_today_hk + 1
    or v_until_date > v_today_hk + 30
  then
    raise exception 'Deferral date out of range' using errcode = '22023';
  end if;
  if pg_catalog.char_length(v_reason) < 1 or pg_catalog.char_length(v_reason) > 500 then
    raise exception 'Deferral reason is required' using errcode = '22023';
  end if;

  -- Lock order matches the invalidation triggers: follow-up, status, linked case, then the
  -- actor's reminder row. A concurrent edit cannot leave a stale reminder behind.
  select * into v_followup from public.adoption_followup where id = p_item for update;
  if not found then
    raise exception 'Follow-up unavailable' using errcode = 'P0002';
  end if;
  if v_followup.assigned_to is null
    or v_followup.assigned_to not in (p_actor::text, actor.email::text)
  then
    raise exception 'Follow-up not assigned to actor' using errcode = '42501';
  end if;
  select * into v_status
  from public.coordinator_status
  where id = v_followup.status_id
  for share;
  if v_followup.completed_at is not null
    or v_status.id is null
    or v_status.category <> 'followup'
    or not v_status.is_active
    or v_status.is_closing
    or v_status.is_final
  then
    raise exception 'Follow-up is no longer open' using errcode = '22023';
  end if;
  if v_followup.adoption_case_id is not null then
    select * into v_case
    from public.adoption_case
    where id = v_followup.adoption_case_id
    for share;
    if not found or v_case.closed_at is not null then
      raise exception 'Follow-up case is closed' using errcode = '22023';
    end if;
  end if;
  if v_followup.priority not in ('low', 'normal') then
    raise exception 'Only non-urgent follow-ups can be deferred' using errcode = '22023';
  end if;
  if v_followup.due_at is not null
    and v_followup.due_at <= pg_catalog.now() + interval '24 hours'
  then
    raise exception 'Follow-up is due soon or overdue' using errcode = '22023';
  end if;

  select * into v_existing
  from public.admin_work_deferral
  where actor_user_id = p_actor
    and item_kind = 'adoption_followup'
    and item_id = p_item
  for update;
  if found then
    v_before := pg_catalog.jsonb_build_object(
      'deferredUntil', v_existing.deferred_until,
      'reason', v_existing.reason,
      'returnedAt', v_existing.returned_at,
      'returnedReason', v_existing.returned_reason
    );
    if v_existing.returned_at is null
      and v_existing.deferred_until = p_until
      and v_existing.reason = v_reason
    then
      return pg_catalog.jsonb_build_object(
        'itemId', p_item,
        'deferred', true,
        'deferredUntil', v_existing.deferred_until
      );
    end if;
  end if;

  insert into public.admin_work_deferral(
    actor_user_id, item_kind, item_id, deferred_until, reason
  ) values (
    p_actor, 'adoption_followup', p_item, p_until, v_reason
  )
  on conflict (actor_user_id, item_kind, item_id) do update
    set deferred_until = excluded.deferred_until,
        reason = excluded.reason,
        returned_at = null,
        returned_reason = null,
        updated_at = pg_catalog.now();

  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  values (
    p_actor,
    'admin_work_deferral.set',
    'adoption_followup',
    p_item::text,
    pg_catalog.jsonb_build_object(
      'deferredUntil', p_until,
      'reason', v_reason,
      'priority', v_followup.priority,
      'dueAt', v_followup.due_at,
      'before', v_before
    )
  );

  return pg_catalog.jsonb_build_object(
    'itemId', p_item,
    'deferred', true,
    'deferredUntil', p_until
  );
end;
$function$;

revoke all on function public.set_admin_work_deferral(uuid, uuid, timestamptz, text)
  from public, anon, authenticated, service_role;
grant execute on function public.set_admin_work_deferral(uuid, uuid, timestamptz, text)
  to service_role;

create or replace function public.admin_personal_assigned_followups(
  p_actor uuid,
  p_limit integer default 3
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  actor public.admin_user%rowtype;
  v_limit integer := greatest(1, least(coalesce(p_limit, 3), 10));
  v_now timestamptz := pg_catalog.now();
begin
  select a.* into actor
  from public.admin_user a
  join auth.users u on u.id = a.auth_user_id
  where a.auth_user_id = p_actor
    and a.status = 'active'
    and a.role in ('staff', 'admin')
    and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until <= v_now);
  if not found then
    raise exception 'Active adoption staff required' using errcode = '42501';
  end if;

  return (
    with actor_followups as (
      select
        f.id,
        f.adoption_case_id,
        f.title,
        f.due_at,
        f.priority,
        f.created_at,
        f.assigned_to,
        f.completed_at,
        d.actor_user_id as deferred_by,
        d.deferred_until,
        d.returned_at,
        d.returned_reason,
        d.updated_at as deferral_updated_at,
        (
          f.assigned_to in (p_actor::text, actor.email::text)
          and f.completed_at is null
          and s.category = 'followup'
          and s.is_active
          and not s.is_closing
          and not s.is_final
        ) as is_open_work,
        (c.id is not null and c.closed_at is not null) as is_case_closed
      from public.adoption_followup f
      join public.coordinator_status s on s.id = f.status_id
      left join public.adoption_case c on c.id = f.adoption_case_id
      left join public.admin_work_deferral d
        on d.actor_user_id = p_actor
        and d.item_kind = 'adoption_followup'
        and d.item_id = f.id
      where f.assigned_to in (p_actor::text, actor.email::text)
         or d.actor_user_id = p_actor
    ),
    evaluated as (
      select
        af.*,
        (
          af.is_open_work
          and af.deferred_by is not null
          and af.returned_at is null
          and af.deferred_until > v_now
          and not af.is_case_closed
          and af.priority in ('low', 'normal')
          and (af.due_at is null or af.due_at > v_now + interval '24 hours')
        ) as is_deferred,
        case
          when af.deferred_by is not null and af.returned_at is not null then af.returned_reason
          when af.deferred_by is not null then
            case
              when not af.is_open_work then
                case
                  when af.completed_at is not null then 'completed'
                  when af.assigned_to not in (p_actor::text, actor.email::text) then 'reassigned'
                  else 'closed'
                end
              when af.is_case_closed then 'case_closed'
              when af.priority not in ('low', 'normal') then 'priority_changed'
              when af.due_at is not null and af.due_at <= v_now then 'overdue'
              when af.due_at is not null and af.due_at <= v_now + interval '24 hours' then 'due_soon'
              when af.deferred_until <= v_now then 'expired'
              else null
            end
          else null
        end as return_reason
      from actor_followups af
    ),
    active as (
      select * from evaluated
      where is_open_work and not is_deferred
      order by due_at asc nulls last, created_at asc, id
      limit v_limit
    ),
    deferred as (
      select * from evaluated
      where is_deferred
      order by deferred_until asc, due_at asc nulls last, id
    ),
    returned as (
      select * from evaluated
      where deferred_by is not null
        and not is_deferred
        and return_reason is not null
      order by coalesce(returned_at, deferral_updated_at, created_at) desc, id
    )
    select pg_catalog.jsonb_build_object(
      'activeCount', (
        select count(*)::integer from evaluated where is_open_work and not is_deferred
      ),
      'activeItems', coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'id', id,
          'caseId', adoption_case_id,
          'title', title,
          'dueAt', due_at,
          'priority', priority,
          'deferrable', (
            not is_case_closed
            and priority in ('low', 'normal')
            and (due_at is null or due_at > v_now + interval '24 hours')
          )
        ) order by due_at asc nulls last, created_at asc, id)
        from active
      ), '[]'::jsonb),
      'deferredCount', (select count(*)::integer from evaluated where is_deferred),
      'deferredItems', coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'id', id,
          'caseId', adoption_case_id,
          'title', title,
          'dueAt', due_at,
          'priority', priority,
          'deferredUntil', deferred_until
        ) order by deferred_until asc, due_at asc nulls last, id)
        from deferred
      ), '[]'::jsonb),
      'returnedCount', (select count(*)::integer from returned),
      'returnedItems', coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'id', id,
          'caseId', case
            when assigned_to in (p_actor::text, actor.email::text) then adoption_case_id
            else null
          end,
          'title', case
            when assigned_to in (p_actor::text, actor.email::text) then title
            else null
          end,
          'dueAt', case
            when assigned_to in (p_actor::text, actor.email::text) then due_at
            else null
          end,
          'priority', case
            when assigned_to in (p_actor::text, actor.email::text) then priority
            else null
          end,
          'deferredUntil', deferred_until,
          'returnedAt', returned_at,
          'returnReason', return_reason
        ) order by coalesce(returned_at, deferral_updated_at, created_at) desc, id)
        from returned
      ), '[]'::jsonb)
    )
  );
end;
$function$;

revoke all on function public.admin_personal_assigned_followups(uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_personal_assigned_followups(uuid, integer)
  to service_role;
