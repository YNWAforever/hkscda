-- Sprint 11A: per-actor Start Here progress, dismissal and reopen.
--
-- The update RPC locks the actor row and applies one command, so two open tabs cannot overwrite
-- each other's completed steps. Reopen deliberately preserves completed steps for the same role.

create table if not exists public.admin_onboarding_state (
  auth_user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('staff', 'treasurer', 'admin')),
  completed_steps jsonb not null default '[]'::jsonb
    check (
      pg_catalog.jsonb_typeof(completed_steps) = 'array'
      and pg_catalog.jsonb_array_length(completed_steps) <= 16
    ),
  dismissed_at timestamptz,
  updated_at timestamptz not null default now()
);

comment on table public.admin_onboarding_state is
  'Per-actor Start Here guide progress. Stores only fixed step ids and dismissal time.';

alter table public.admin_onboarding_state enable row level security;
revoke all on table public.admin_onboarding_state from public, anon, authenticated;
grant select, insert, update on table public.admin_onboarding_state to service_role;

drop trigger if exists set_updated_at on public.admin_onboarding_state;
create trigger set_updated_at before update on public.admin_onboarding_state
  for each row execute function public.set_updated_at();

create or replace function public.update_admin_onboarding_state(
  p_actor uuid,
  p_role text,
  p_action text,
  p_step_id text,
  p_now timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_allowed text[];
  v_step text;
  v_steps jsonb := '[]'::jsonb;
  v_next_steps jsonb := '[]'::jsonb;
  v_dismissed timestamptz;
  v_row public.admin_onboarding_state%rowtype;
  v_now timestamptz := coalesce(p_now, clock_timestamp());
begin
  if p_actor is null then
    raise exception 'onboarding_actor_required' using errcode = '22023';
  end if;

  if p_role = 'admin' then
    v_allowed := array[
      'quick_nav',
      'setup_health',
      'payment_methods',
      'access_roles',
      'adoption_queue',
      'payment_exceptions',
      'content_review'
    ];
  elsif p_role = 'staff' then
    v_allowed := array[
      'quick_nav',
      'adoption_queue',
      'followup_tasks',
      'volunteer_overview',
      'content_review'
    ];
  elsif p_role = 'treasurer' then
    v_allowed := array[
      'quick_nav',
      'setup_health',
      'payment_methods',
      'payment_exceptions',
      'sponsorship_proofs',
      'supporter_records'
    ];
  else
    raise exception 'invalid_onboarding_role' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.admin_user
    where auth_user_id = p_actor
      and status = 'active'
      and role = p_role
  ) then
    raise exception 'onboarding_actor_denied' using errcode = '42501';
  end if;

  if p_action not in ('complete_step', 'dismiss', 'reopen') then
    raise exception 'invalid_onboarding_action' using errcode = '22023';
  end if;

  if p_action = 'complete_step'
     and (p_step_id is null or not (p_step_id = any(v_allowed))) then
    raise exception 'invalid_onboarding_step' using errcode = '22023';
  end if;

  insert into public.admin_onboarding_state (
    auth_user_id, role, completed_steps, dismissed_at, updated_at
  ) values (
    p_actor, p_role, '[]'::jsonb, null, v_now
  )
  on conflict (auth_user_id) do nothing;

  select * into v_row
  from public.admin_onboarding_state
  where auth_user_id = p_actor
  for update;

  if not found then
    raise exception 'onboarding_state_unavailable' using errcode = '55000';
  end if;

  if v_row.role = p_role then
    foreach v_step in array v_allowed loop
      if pg_catalog.jsonb_exists(
        case
          when pg_catalog.jsonb_typeof(v_row.completed_steps) = 'array'
            then v_row.completed_steps
          else '[]'::jsonb
        end,
        v_step
      ) then
        v_steps := v_steps || pg_catalog.to_jsonb(v_step);
      end if;
    end loop;
    v_dismissed := v_row.dismissed_at;
  else
    v_steps := '[]'::jsonb;
    v_dismissed := null;
  end if;

  if p_action = 'complete_step' and not pg_catalog.jsonb_exists(v_steps, p_step_id) then
    foreach v_step in array v_allowed loop
      if v_step = p_step_id or pg_catalog.jsonb_exists(v_steps, v_step) then
        v_next_steps := v_next_steps || pg_catalog.to_jsonb(v_step);
      end if;
    end loop;
    v_steps := v_next_steps;
  elsif p_action = 'dismiss' then
    v_dismissed := v_now;
  elsif p_action = 'reopen' then
    v_dismissed := null;
  end if;

  update public.admin_onboarding_state
  set role = p_role,
      completed_steps = v_steps,
      dismissed_at = v_dismissed,
      updated_at = v_now
  where auth_user_id = p_actor;

  return pg_catalog.jsonb_build_object(
    'role', p_role,
    'completed_steps', v_steps,
    'dismissed_at', v_dismissed
  );
end;
$$;

revoke all on function public.update_admin_onboarding_state(uuid, text, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.update_admin_onboarding_state(uuid, text, text, text, timestamptz)
  to service_role;
