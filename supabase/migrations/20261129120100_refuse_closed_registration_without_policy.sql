-- Staff approval still goes through set_volunteer_registration_status_with_audit, whose body
-- is pinned and does not read registrations_closed_at. volunteer_enforce_registration_policy
-- only applies the booking policy when policy_version_id is set. Once an activity with no
-- policy has started, that trigger returns the new row, so a waitlisted registration can be
-- approved by hand after close.
--
-- This trigger runs first (its name sorts before volunteer_registration_policy) and refuses
-- that transition. Activities that have a policy are left to the existing trigger, which
-- already answers registration_closed. The pinned status RPC is not redefined.

create or replace function public.volunteer_refuse_closed_registration_without_policy()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_activity public.volunteer_activity%rowtype;
begin
  if tg_op = 'UPDATE'
     and new.status is not distinct from old.status
     and new.activity_id is not distinct from old.activity_id then
    return new;
  end if;
  if new.status not in ('pending', 'approved', 'waitlisted') then
    return new;
  end if;
  select * into v_activity from public.volunteer_activity where id = new.activity_id;
  if v_activity.policy_version_id is not null then
    return new;
  end if;
  if v_activity.registrations_closed_at is not null
     and v_activity.registrations_closed_at <= clock_timestamp() then
    raise exception 'volunteer_policy_denied:%', 'registration_closed' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists volunteer_registration_closed_without_policy on public.volunteer_registration;
create trigger volunteer_registration_closed_without_policy
  before insert or update on public.volunteer_registration
  for each row
  execute function public.volunteer_refuse_closed_registration_without_policy();

revoke all on function public.volunteer_refuse_closed_registration_without_policy()
  from public, anon, authenticated, service_role;
grant execute on function public.volunteer_refuse_closed_registration_without_policy()
  to service_role;
