-- Product rule (2026-11-25): an adoption case keeps its original closed_at.
--
-- change_adoption_case_status (latest: 20261030101000) set closed_at to the new close time on
-- every move to a closing status, so moving a closed case to another closing status (closed to
-- rejected, say) reset its close time to now and lost when the case actually ended.
--
-- Redefined from 20261030101000 with only the closed_at expression changed:
--   * open (or unknown) status -> closing status: closed_at = p_closed_at, else clock_timestamp()
--     (unchanged);
--   * closing status -> closing status: the case's existing closed_at is kept; only a legacy
--     case closed with no closed_at gets the new close time;
--   * any -> non-closing status (a reopen): closed_at is cleared (unchanged, and a reopen from a
--     closing status still needs a note, BUG-34).
-- v_current is the case's status before the change, read after the case row lock. Every other
-- statement, the signature, security definer, search_path and grants are unchanged.

create or replace function public.change_adoption_case_status(
  p_case_id uuid,
  p_status_id uuid,
  p_actor_user_id uuid,
  p_note text,
  p_closed_at timestamptz
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status public.coordinator_status%rowtype;
  v_case public.adoption_case%rowtype;
  v_current public.coordinator_status%rowtype;
begin
  perform 1
  from public.admin_user
  where auth_user_id = p_actor_user_id
    and status = 'active'
    and role in ('staff', 'admin')
  for share;
  if not found then
    raise exception 'Actor % is not an active staff/admin user', p_actor_user_id
      using errcode = '42501';
  end if;

  select * into v_status
  from public.coordinator_status
  where id = p_status_id
    and category = 'adoption_case'
    and is_active
  for share;
  if not found then
    raise exception 'Invalid or inactive adoption case status'
      using errcode = '22023';
  end if;

  -- BUG-34: lock the case, then refuse a finalised case and an unexplained reopen.
  select * into v_case
  from public.adoption_case
  where id = p_case_id
  for update;
  if not found then
    raise exception 'Adoption case not found' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.successful_adoption where adoption_case_id = p_case_id
  ) then
    raise exception 'Finalized adoption case status cannot change';
  end if;

  select * into v_current
  from public.coordinator_status
  where id = v_case.status_id;
  if found
    and v_current.is_closing
    and not v_status.is_closing
    and btrim(coalesce(p_note, '')) = ''
  then
    raise exception 'reason_required';
  end if;

  update public.adoption_case
  set status_id = p_status_id,
      closed_at = case
        -- A case keeps its first close time: moving between closing statuses (closed to
        -- rejected) leaves closed_at alone; only an open-to-closing move sets it.
        when v_status.is_closing and coalesce(v_current.is_closing, false)
          then coalesce(v_case.closed_at, p_closed_at, clock_timestamp())
        when v_status.is_closing then coalesce(p_closed_at, clock_timestamp())
        else null
      end
  where id = p_case_id;
  if not found then
    raise exception 'Adoption case not found' using errcode = 'P0002';
  end if;

  -- BUG-36: a closed case's intake items leave the open inbox. An item is the case's when it
  -- links the case, or (when its link step failed) carries the case's public application.
  if v_status.is_closing then
    update public.adoption_intake_item
    set resolved_at = clock_timestamp()
    where resolved_at is null
      and (
        adoption_case_id = p_case_id
        or public_application_id = v_case.public_application_id
      );
  end if;

  insert into public.coordinator_status_history (
    entity_type, entity_id, status_id, actor_user_id, note
  ) values (
    'adoption_case', p_case_id, p_status_id, p_actor_user_id, p_note
  );

  insert into public.audit_log (
    actor_user_id, action, entity, entity_id, detail
  ) values (
    p_actor_user_id,
    'adoption_case.status_change',
    'adoption_case',
    p_case_id::text,
    jsonb_build_object('statusId', p_status_id, 'note', p_note)
  );
end;
$$;

revoke all on function public.change_adoption_case_status(uuid,uuid,uuid,text,timestamptz)
  from public, anon, authenticated;
grant execute on function public.change_adoption_case_status(uuid,uuid,uuid,text,timestamptz)
  to service_role;
