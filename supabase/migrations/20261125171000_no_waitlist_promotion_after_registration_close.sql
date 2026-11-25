-- Product rule (2026-11-25): no waitlist promotion after registration closes.
--
-- The hourly volunteer job (src/lib/volunteers/jobs/repository.server.ts, `promote`) approved
-- every waitlisted registration on an upcoming activity through
-- set_volunteer_registration_status_with_audit, including activities whose registration had been
-- closed (`volunteer_activity.registrations_closed_at` set by the bulk "close registration"
-- command, without cancelling the activity). For an activity bound to a booking policy the
-- registration trigger already refuses that (volunteer_policy_evaluate answers
-- `registration_closed`), but an activity with no policy version skips the trigger's policy check,
-- so its waitlist was still promoted.
--
-- The hourly job is the only automatic promotion path: cancelling or rejecting a registration
-- does not promote anyone (no trigger or RPC moves a waitlisted row to approved on its own), and
-- staff approval stays a manual decision through set_volunteer_registration_status_with_audit.
--
-- This migration adds public.promote_waitlisted_volunteer_registration_with_audit, which the job
-- now calls instead. Under the same locks, taken in the same order, as
-- set_volunteer_registration_status_with_audit (volunteer-domain advisory lock, the activity's
-- advisory lock, then the activity row), it:
--   * answers {"kind":"not_found"} for an unknown registration;
--   * answers {"kind":"registration_closed"} when the activity's registrations_closed_at is set
--     and not in the future (clock_timestamp(), the clock the volunteer policy evaluator and the
--     close command use);
--   * answers {"kind":"conflict"} when the registration is no longer waitlisted;
--   * otherwise delegates to set_volunteer_registration_status_with_audit with status
--     'approved', which keeps its actor check, optimistic updated_at check, capacity check,
--     policy trigger and audit_log row unchanged (the advisory locks are re-entrant).
-- set_volunteer_registration_status_with_audit itself is not redefined (its body is pinned by the
-- volunteer release guards). security definer, search_path = public, pg_temp, service_role only.

create or replace function public.promote_waitlisted_volunteer_registration_with_audit(
  p_registration_id uuid,
  p_actor_user_id uuid,
  p_expected_updated_at timestamptz,
  p_internal_notes text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_activity_id uuid;
  v_closed_at timestamptz;
  v_status text;
begin
  perform pg_advisory_xact_lock(hashtextextended('volunteer-domain', 0));
  select activity_id into v_activity_id
  from public.volunteer_registration
  where id = p_registration_id;
  if not found then
    return jsonb_build_object('kind', 'not_found');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_activity_id::text, 0));
  select registrations_closed_at into v_closed_at
  from public.volunteer_activity
  where id = v_activity_id
  for update;
  -- No promotion once registration has closed.
  if v_closed_at is not null and v_closed_at <= clock_timestamp() then
    return jsonb_build_object('kind', 'registration_closed');
  end if;
  select status into v_status
  from public.volunteer_registration
  where id = p_registration_id and activity_id = v_activity_id;
  if not found or v_status is distinct from 'waitlisted' then
    return jsonb_build_object('kind', 'conflict');
  end if;
  return public.set_volunteer_registration_status_with_audit(
    p_registration_id => p_registration_id,
    p_actor_user_id => p_actor_user_id,
    p_expected_updated_at => p_expected_updated_at,
    p_status => 'approved',
    p_internal_notes => p_internal_notes,
    p_update_internal_notes => true
  );
end;
$$;

revoke all on function public.promote_waitlisted_volunteer_registration_with_audit(uuid, uuid, timestamptz, text)
  from public, anon, authenticated, service_role;
grant execute on function public.promote_waitlisted_volunteer_registration_with_audit(uuid, uuid, timestamptz, text)
  to service_role;
