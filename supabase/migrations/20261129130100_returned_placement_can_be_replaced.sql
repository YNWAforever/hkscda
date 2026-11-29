-- A returned placement can be replaced on the same case.
--
-- 20261129130000 stops a returned row from freezing the case, but the insert of the
-- next placement still fails: successful_adoption_case_animal_key,
-- successful_adoption_single_case_key and successful_adoption_joint_case_key count
-- returned rows, and the approved match stays active, so a new match is refused.
-- Those three indexes now cover only unreturned rows. The case number stays unique
-- after a return, so the next placement needs its own number. Returning a placement
-- declines that animal's active match (the partner of a joint pair is left as it is).

create or replace function public.record_adoption_return_with_audit(
  p_actor uuid,
  p_successful_adoption_id uuid,
  p_reason text,
  p_returned_at timestamptz default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_adoption public.successful_adoption%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_animal_status text;
  v_returned_at timestamptz := coalesce(p_returned_at, now());
  v_declined_match_status uuid;
begin
  if not exists (
    select 1
    from public.admin_user
    where auth_user_id = p_actor
      and status = 'active'
      and role in ('staff', 'admin')
  ) then
    raise exception 'Actor % is not an active staff/admin user', p_actor
      using errcode = '42501';
  end if;

  if v_reason = '' then
    raise exception 'reason_required';
  end if;

  select *
  into v_adoption
  from public.successful_adoption
  where id = p_successful_adoption_id
  for update;

  if not found then
    raise exception 'Successful adoption not found' using errcode = 'P0002';
  end if;

  if v_adoption.returned_at is not null then
    raise exception 'Adoption already returned';
  end if;

  -- Draft before animal, as publication, the status RPC and finalize lock them.
  perform 1
  from public.animal_draft
  where id = v_adoption.animal_id
  for update;

  select status
  into v_animal_status
  from public.animals
  where id = v_adoption.animal_id
  for update;

  update public.successful_adoption
  set
    returned_at = v_returned_at,
    returned_by = p_actor,
    return_reason = v_reason
  where id = p_successful_adoption_id;
  select id into v_declined_match_status
  from public.coordinator_status
  where category = 'match' and key = 'declined' and is_active
  for share;
  if not found then
    raise exception 'Declined match status required' using errcode = '23514';
  end if;

  update public.animal_match
  set
    is_approved = false,
    status_id = v_declined_match_status,
    updated_by = p_actor
  where adoption_case_id = v_adoption.adoption_case_id
    and animal_id = v_adoption.animal_id
    and is_active_match;

  -- The animal can be matched and adopted again. Only an animal still marked adopted moves;
  -- staff may already have set it to fostered or available.
  if v_animal_status = 'adopted' then
    perform public.update_animal_status_with_audit(
      p_actor, v_adoption.animal_id, 'available', now()
    );
  end if;

  insert into public.audit_log (
    actor_user_id,
    action,
    entity,
    entity_id,
    detail
  ) values (
    p_actor,
    'successful_adoption.return',
    'adoption_case',
    v_adoption.adoption_case_id::text,
    jsonb_build_object(
      'successfulAdoptionId', v_adoption.id,
      'animalId', v_adoption.animal_id,
      'caseNumber', v_adoption.case_number,
      'returnedAt', v_returned_at,
      'reason', v_reason,
      'animalStatusFrom', v_animal_status
    )
  );

  return jsonb_build_object('id', v_adoption.id, 'returnedAt', v_returned_at);
end;
$$;

revoke all on function public.record_adoption_return_with_audit(uuid, uuid, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.record_adoption_return_with_audit(uuid, uuid, text, timestamptz)
  to service_role;

drop index if exists public.successful_adoption_case_animal_key;
create unique index successful_adoption_case_animal_key
  on public.successful_adoption (adoption_case_id, animal_id)
  where returned_at is null;

drop index if exists public.successful_adoption_single_case_key;
create unique index successful_adoption_single_case_key
  on public.successful_adoption (adoption_case_id)
  where joint_position is null and returned_at is null;

drop index if exists public.successful_adoption_joint_case_key;
create unique index successful_adoption_joint_case_key
  on public.successful_adoption (adoption_case_id, joint_position)
  where joint_position is not null and returned_at is null;
