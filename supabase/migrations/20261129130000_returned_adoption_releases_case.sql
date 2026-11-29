-- A returned placement is not a current adoption, matching the public counts.
--
-- change_adoption_case_status, finalize_successful_adoption and the animal_match
-- create branch still treated any successful_adoption row as final. After every
-- placement on a case was returned, staff could not change the case status, record
-- a new match, or finalise the case again. An unreturned placement still blocks
-- all three. Each function is otherwise the previous body, with the same signature,
-- security definer, search_path and grants.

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
    select 1 from public.successful_adoption where adoption_case_id = p_case_id and returned_at is null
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

create or replace function public.finalize_successful_adoption(
  p_adoption_case_id uuid,
  p_match_id uuid,
  p_outcome_status_id uuid,
  p_case_number text,
  p_adoption_fee_cents integer,
  p_approval_date date,
  p_pickup_date date,
  p_approved_by uuid
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_case public.adoption_case%rowtype;
  v_match record;
  v_outcome public.coordinator_status%rowtype;
  v_case_status public.coordinator_status%rowtype;
  v_approved_status_id uuid;
  v_is_joint boolean := false;
  v_case_marker jsonb;
  v_detail_marker jsonb;
  v_detail_found boolean := false;
  v_pair_ids uuid[];
  v_pair_ranks integer[];
  v_case_ids uuid[];
  v_detail_ids uuid[];
  v_animal_ids uuid[];
  v_match_ids uuid[];
  v_lock_ids uuid[];
  v_status_by_animal jsonb := '{}'::jsonb;
  v_adoption_ids uuid[] := '{}';
  v_animal_id uuid;
  v_match_id uuid;
  v_animal_status text;
  v_adoption_id uuid;
  v_index integer;
begin
  if not exists (
    select 1 from public.admin_user
    where auth_user_id = p_approved_by and status = 'active' and role in ('staff', 'admin')
  ) then
    raise exception 'Actor % is not an active staff/admin user', p_approved_by
      using errcode = '42501';
  end if;

  -- Lock the case first: concurrent finalisations of the same placement serialise here before
  -- either can approve/read matches, so opposite anchors cannot both win.
  select * into v_case from public.adoption_case where id = p_adoption_case_id for update;
  if not found then
    raise exception 'Adoption case not found';
  end if;
  if v_case.supporter_id is null then
    raise exception 'Adoption case is missing supporter';
  end if;
  if v_case.adopter_profile_id is null then
    raise exception 'Adoption case is missing adopter profile';
  end if;

  -- Pair marker: the case marker and the linked application's saved rows must agree. When the
  -- public application's questionnaire says joint, the case must say the same and vice versa.
  v_case_marker := nullif(coalesce(v_case.preferences, '{}'::jsonb) -> 'jointAdoption', 'null'::jsonb);

  if v_case.public_application_id is not null then
    select questionnaire -> 'jointAdoption'
    into v_detail_marker
    from public.adoption_application_detail
    where public_application_id = v_case.public_application_id
    for share;
    v_detail_found := found;
    v_detail_marker := nullif(v_detail_marker, 'null'::jsonb);
  end if;

  if v_case_marker is null then
    if v_detail_marker is not null then
      raise exception 'Invalid joint adoption request';
    end if;
  else
    v_is_joint := true;
    if not v_detail_found or v_detail_marker is null then
      raise exception 'Invalid joint adoption request';
    end if;
    if jsonb_typeof(v_case_marker -> 'animalIds') <> 'array'
      or jsonb_array_length(v_case_marker -> 'animalIds') <> 2
      or jsonb_typeof(v_detail_marker -> 'animalIds') <> 'array'
      or jsonb_array_length(v_detail_marker -> 'animalIds') <> 2
    then
      raise exception 'Invalid joint adoption request';
    end if;

    select array_agg(member.value::uuid order by member.ordinality)
    into v_case_ids
    from jsonb_array_elements_text(v_case_marker -> 'animalIds')
      with ordinality as member(value, ordinality)
    where member.value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

    select array_agg(member.value::uuid order by member.ordinality)
    into v_detail_ids
    from jsonb_array_elements_text(v_detail_marker -> 'animalIds')
      with ordinality as member(value, ordinality)
    where member.value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

    if coalesce(cardinality(v_case_ids), 0) <> 2
      or coalesce(cardinality(v_detail_ids), 0) <> 2
      or v_case_ids[1] = v_case_ids[2]
      or v_case_ids is distinct from v_detail_ids
    then
      raise exception 'Invalid joint adoption request';
    end if;

    -- Both saved preference rows for the linked application, exactly ranks 1/2 in canonical
    -- order. Locked before read so a concurrent edit cannot make the pair change underneath.
    perform 1
    from public.adoption_application_animal_preference
    where public_application_id = v_case.public_application_id
    order by rank
    for share;

    if (
      select count(*) from public.adoption_application_animal_preference
      where public_application_id = v_case.public_application_id
    ) <> 2 then
      raise exception 'Invalid joint adoption request';
    end if;

    select array_agg(animal_id order by rank), array_agg(rank order by rank)
    into v_pair_ids, v_pair_ranks
    from public.adoption_application_animal_preference
    where public_application_id = v_case.public_application_id;

    if v_pair_ranks is distinct from array[1, 2]
      or coalesce(cardinality(v_pair_ids), 0) <> 2
      or v_pair_ids[1] = v_pair_ids[2]
      or v_case_ids is distinct from v_pair_ids
    then
      raise exception 'Invalid joint adoption request';
    end if;
  end if;

  -- Lock matches in a stable order before reading approval, so a concurrent de-approval either
  -- commits first (we refuse) or waits (we finalise what was approved).
  if v_is_joint then
    v_lock_ids := (
      select array_agg(animal_id order by animal_id)
      from unnest(v_pair_ids) as pair(animal_id)
    );
    foreach v_animal_id in array v_lock_ids loop
      perform 1 from public.animal_match
      where adoption_case_id = p_adoption_case_id and animal_id = v_animal_id
      for update;
    end loop;

    v_animal_ids := v_pair_ids;
    v_match_ids := '{}';
    foreach v_animal_id in array v_animal_ids loop
      select
        animal_match.id, animal_match.is_approved,
        coordinator_status.key, coordinator_status.is_active, coordinator_status.is_final
      into v_match
      from public.animal_match
      join public.coordinator_status
        on coordinator_status.category = 'match' and coordinator_status.id = animal_match.status_id
      where animal_match.adoption_case_id = p_adoption_case_id
        and animal_match.animal_id = v_animal_id
        and animal_match.is_active_match;

      if not found
        or v_match.is_approved is not true
        or v_match.key <> 'approved'
        or v_match.is_active is not true
        or v_match.is_final is not true
      then
        raise exception 'Joint adoption requires both animals matched and approved';
      end if;

      v_match_ids := v_match_ids || v_match.id;
    end loop;

    if p_match_id is null or not (p_match_id = any (v_match_ids)) then
      raise exception 'Match does not belong to this joint adoption';
    end if;
  else
    select
      animal_match.id, animal_match.animal_id, animal_match.is_approved,
      coordinator_status.key, coordinator_status.is_active, coordinator_status.is_final
    into v_match
    from public.animal_match
    join public.coordinator_status
      on coordinator_status.category = 'match' and coordinator_status.id = animal_match.status_id
    where animal_match.id = p_match_id and animal_match.adoption_case_id = p_adoption_case_id
    for update of animal_match;

    if not found then
      raise exception 'Match not found for adoption case';
    end if;
    if v_match.is_approved is not true
      or v_match.key <> 'approved'
      or v_match.is_active is not true
      or v_match.is_final is not true
    then
      raise exception 'Match must be approved before finalization';
    end if;

    v_animal_ids := array[v_match.animal_id];
    v_match_ids := array[p_match_id];
  end if;

  select * into v_outcome from public.coordinator_status where id = p_outcome_status_id;
  if not found
    or v_outcome.category <> 'final_outcome'
    or v_outcome.is_active is not true
    or v_outcome.is_final is not true
    or v_outcome.key <> 'adopted'
  then
    raise exception 'Invalid successful adoption outcome status';
  end if;

  if exists (
    select 1 from public.successful_adoption where adoption_case_id = p_adoption_case_id and returned_at is null
  ) then
    raise exception 'Adoption case already finalized';
  end if;

  select * into v_case_status from public.coordinator_status where id = v_case.status_id;
  if found and v_case_status.is_closing and v_case_status.key <> 'approved' then
    raise exception 'Adoption case is closed';
  end if;

  select id into v_approved_status_id
  from public.coordinator_status
  where category = 'adoption_case' and key = 'approved';
  if not found then
    raise exception 'Approved adoption case status not found';
  end if;

  -- Draft then animal, in animal-id order, the order publication and the status RPC use.
  v_lock_ids := (
    select array_agg(animal_id order by animal_id)
    from unnest(v_animal_ids) as pair(animal_id)
  );
  foreach v_animal_id in array v_lock_ids loop
    perform 1 from public.animal_draft where id = v_animal_id for update;
    select status into v_animal_status from public.animals where id = v_animal_id for update;
    if not found then
      raise exception 'Approved match has no animal';
    end if;
    if exists (
      select 1 from public.successful_adoption
      where animal_id = v_animal_id and returned_at is null
    ) then
      raise exception 'Animal already has a successful adoption';
    end if;
    v_status_by_animal := v_status_by_animal || jsonb_build_object(v_animal_id::text, v_animal_status);
  end loop;

  -- Anchor (position 1) carries the fee; the linked row null so a pair is not counted twice.
  for v_index in 1 .. cardinality(v_animal_ids) loop
    insert into public.successful_adoption (
      adoption_case_id, animal_id, joint_position, supporter_id, adopter_profile_id,
      outcome_status_id, case_number, adoption_fee_cents, approval_date, pickup_date, approved_by
    ) values (
      p_adoption_case_id,
      v_animal_ids[v_index],
      case when v_is_joint then v_index::smallint else null end,
      v_case.supporter_id,
      v_case.adopter_profile_id,
      p_outcome_status_id,
      p_case_number,
      case when v_is_joint and v_index > 1 then null else p_adoption_fee_cents end,
      p_approval_date,
      p_pickup_date,
      p_approved_by
    )
    returning id into v_adoption_id;
    v_adoption_ids := v_adoption_ids || v_adoption_id;
  end loop;

  foreach v_match_id in array v_match_ids loop
    update public.animal_match
    set is_approved = true, updated_by = p_approved_by
    where id = v_match_id;
  end loop;

  update public.adoption_case
  set
    approved_animal_id = v_animal_ids[1],
    status_id = v_approved_status_id,
    processed = true,
    closed_at = coalesce(closed_at, now())
  where id = p_adoption_case_id;

  -- BUG-36: a finalised case's intake items leave the open inbox.
  update public.adoption_intake_item
  set resolved_at = now()
  where resolved_at is null
    and (
      adoption_case_id = p_adoption_case_id
      or public_application_id = v_case.public_application_id
    );

  insert into public.coordinator_status_history (
    entity_type, entity_id, status_id, actor_user_id, note
  ) values (
    'adoption_case', p_adoption_case_id, v_approved_status_id, p_approved_by, null
  );

  -- Both animals leave the matchable pool; the status RPC writes each audit row (BUG-01).
  foreach v_animal_id in array v_animal_ids loop
    if (v_status_by_animal ->> v_animal_id::text) is distinct from 'adopted' then
      perform public.update_animal_status_with_audit(
        p_approved_by, v_animal_id, 'adopted', now()
      );
    end if;
  end loop;

  insert into public.audit_log (
    actor_user_id, action, entity, entity_id, detail
  ) values (
    p_approved_by,
    'successful_adoption.finalize',
    'adoption_case',
    p_adoption_case_id::text,
    jsonb_build_object(
      'successfulAdoptionId', v_adoption_ids[1],
      'animalId', v_animal_ids[1],
      'matchId', v_match_ids[1],
      'caseNumber', p_case_number,
      'animalStatusFrom', v_status_by_animal ->> v_animal_ids[1]::text
    ) || case
      when v_is_joint then jsonb_build_object(
        'jointAdoption', true,
        'successfulAdoptionIds', to_jsonb(v_adoption_ids),
        'animalIds', to_jsonb(v_animal_ids),
        'matchIds', to_jsonb(v_match_ids),
        'jointAnimalId', v_animal_ids[2],
        'jointMatchId', v_match_ids[2]
      )
      else '{}'::jsonb
    end
  );

  return v_adoption_ids[1];
end;
$$;

revoke execute on function public.finalize_successful_adoption(uuid, uuid, uuid, text, integer, date, date, uuid)
  from public, anon, authenticated;
grant execute on function public.finalize_successful_adoption(uuid, uuid, uuid, text, integer, date, date, uuid)
  to service_role;

create or replace function public.mutate_adoption_coordinator_with_audit(p_actor_user_id uuid, p_entity text, p_operation text, p_id uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor public.admin_user%rowtype;
  current_status public.coordinator_status%rowtype;
  desired_status public.coordinator_status%rowtype;
  current_task public.adoption_followup%rowtype;
  desired_task public.adoption_followup%rowtype;
  linked_status public.coordinator_status%rowtype;
  match_case public.adoption_case%rowtype;
  match_case_status public.coordinator_status%rowtype;
  match_animal_status text;
  match_animal_retired_at timestamptz;
  result jsonb;
  action_name text;
  audit_detail jsonb := '{}'::jsonb;
begin
  perform 1 from auth.users u
  where u.id = p_actor_user_id and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until <= pg_catalog.clock_timestamp())
  for share;
  if not found then
    raise exception 'Active staff or admin actor required' using errcode = '42501';
  end if;
  select * into actor
  from public.admin_user
  where auth_user_id = p_actor_user_id
    and status = 'active'
    and role in ('staff', 'admin')
  for share;
  if not found then
    raise exception 'Active staff or admin actor required' using errcode = '42501';
  end if;
  if p_entity = 'coordinator_status' and actor.role <> 'admin' then
    raise exception 'Admin actor required for status mutation' using errcode = '42501';
  end if;

  if p_entity = 'coordinator_status' and p_operation = 'create' then
    insert into public.coordinator_status (
      category, key, label_zh, label_en, sort_order, color,
      is_active, is_closing, is_final
    ) values (
      p_payload->>'category', p_payload->>'key',
      p_payload->>'label_zh', p_payload->>'label_en',
      (p_payload->>'sort_order')::integer, p_payload->>'color',
      (p_payload->>'is_active')::boolean,
      (p_payload->>'is_closing')::boolean,
      (p_payload->>'is_final')::boolean
    )
    returning to_jsonb(coordinator_status.*) into result;
    action_name := 'coordinator_status.create';
    audit_detail := jsonb_build_object('category', result->>'category', 'key', result->>'key');

  elsif p_entity = 'coordinator_status' and p_operation in ('update', 'delete') then
    select * into current_status from public.coordinator_status
    where id = p_id for update;
    if not found then
      raise exception 'Status not found' using errcode = 'P0002';
    end if;
    if p_operation = 'delete' then
      if current_status.is_system then
        raise exception 'System statuses cannot be deleted' using errcode = '23514';
      end if;
      delete from public.coordinator_status where id = p_id
      returning to_jsonb(coordinator_status.*) into result;
      action_name := 'coordinator_status.delete';
      audit_detail := pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
        'category', current_status.category, 'key', current_status.key,
        'reason', nullif(pg_catalog.btrim(p_payload->>'reason'), '')));
    else
      select * into desired_status
      from jsonb_populate_record(current_status, p_payload);
      if current_status.is_system and
         (desired_status.key <> current_status.key or desired_status.category <> current_status.category) then
        raise exception 'System status identity cannot be changed' using errcode = '23514';
      end if;
      -- OPS-02: the three semantic flags are part of a system status's identity. Labels,
      -- colour and sort order stay editable; changing is_active/is_closing/is_final would
      -- break the seeded status keys the adoption lifecycle reads.
      if current_status.is_system and
         (desired_status.is_active is distinct from current_status.is_active
          or desired_status.is_closing is distinct from current_status.is_closing
          or desired_status.is_final is distinct from current_status.is_final) then
        raise exception 'System status flags cannot be changed' using errcode = '23514';
      end if;
      update public.coordinator_status set
        category = desired_status.category,
        key = desired_status.key,
        label_zh = desired_status.label_zh,
        label_en = desired_status.label_en,
        sort_order = desired_status.sort_order,
        color = desired_status.color,
        is_active = desired_status.is_active,
        is_closing = desired_status.is_closing,
        is_final = desired_status.is_final
      where id = p_id
      returning to_jsonb(coordinator_status.*) into result;
      action_name := 'coordinator_status.update';
      audit_detail := p_payload;
    end if;

  elsif p_entity = 'adoption_followup' and p_operation = 'create' then
    select * into desired_task
    from jsonb_populate_record(null::public.adoption_followup, p_payload);
    select * into linked_status from public.coordinator_status
    where id = desired_task.status_id and category = 'followup' and is_active;
    if not found then
      raise exception 'Active followup status required' using errcode = '23514';
    end if;
    insert into public.adoption_followup (
      adoption_case_id, adopter_profile_id, animal_id, status_id,
      title, task_type, priority, due_at, scheduled_at, completed_at,
      assigned_to, volunteer, contact_channel, outcome, next_step_at, remarks,
      has_window_net, environment, score, created_by, updated_by
    ) values (
      desired_task.adoption_case_id, desired_task.adopter_profile_id,
      desired_task.animal_id, desired_task.status_id,
      desired_task.title, desired_task.task_type, desired_task.priority,
      desired_task.due_at, desired_task.scheduled_at, desired_task.completed_at,
      desired_task.assigned_to, desired_task.volunteer, desired_task.contact_channel,
      desired_task.outcome, desired_task.next_step_at, desired_task.remarks,
      desired_task.has_window_net, desired_task.environment, desired_task.score,
      p_actor_user_id, p_actor_user_id
    )
    returning to_jsonb(adoption_followup.*) into result;
    action_name := 'coordinator_task.create';
    audit_detail := jsonb_build_object(
      'adoptionCaseId', desired_task.adoption_case_id,
      'adopterProfileId', desired_task.adopter_profile_id,
      'animalId', desired_task.animal_id,
      'statusId', desired_task.status_id,
      'priority', desired_task.priority,
      'dueAt', desired_task.due_at
    );

  elsif p_entity = 'adoption_followup' and p_operation = 'update' then
    select * into current_task from public.adoption_followup
    where id = p_id for update;
    if not found then
      raise exception 'Task not found' using errcode = 'P0002';
    end if;
    select * into desired_task
    from jsonb_populate_record(current_task, p_payload);
    select * into linked_status from public.coordinator_status
    where id = desired_task.status_id and category = 'followup'
      and (is_active or not (p_payload ? 'status_id'));
    if not found then
      raise exception 'Active followup status required' using errcode = '23514';
    end if;
    update public.adoption_followup set
      adoption_case_id = desired_task.adoption_case_id,
      adopter_profile_id = desired_task.adopter_profile_id,
      animal_id = desired_task.animal_id,
      status_id = desired_task.status_id,
      title = desired_task.title,
      task_type = desired_task.task_type,
      priority = desired_task.priority,
      due_at = desired_task.due_at,
      scheduled_at = desired_task.scheduled_at,
      completed_at = desired_task.completed_at,
      assigned_to = desired_task.assigned_to,
      volunteer = desired_task.volunteer,
      contact_channel = desired_task.contact_channel,
      outcome = desired_task.outcome,
      next_step_at = desired_task.next_step_at,
      remarks = desired_task.remarks,
      has_window_net = desired_task.has_window_net,
      environment = desired_task.environment,
      score = desired_task.score,
      updated_by = p_actor_user_id
    where id = p_id
    returning to_jsonb(adoption_followup.*) into result;
    action_name := case
      when p_payload ? 'status_id' and linked_status.key = 'completed' then 'coordinator_task.complete'
      when p_payload ? 'status_id' and linked_status.key = 'cancelled' then 'coordinator_task.cancel'
      else 'coordinator_task.update'
    end;
    audit_detail := p_payload - 'updated_by';

  elsif p_entity = 'animal_match' and p_operation = 'create' then
    select * into linked_status from public.coordinator_status
    where id = (p_payload->>'status_id')::uuid and category = 'match' and is_active;
    if not found then
      raise exception 'Active match status required' using errcode = '23514';
    end if;
    -- BUG-42: lock the case (serialising matches on it), then refuse a closed or finalised
    -- case, an animal that is not available or fostered, and a second active match for the
    -- same case and animal. Case before animal, as in finalize_successful_adoption.
    select * into match_case from public.adoption_case
    where id = (p_payload->>'adoption_case_id')::uuid
    for update;
    if not found then
      raise exception 'Adoption case not found' using errcode = 'P0002';
    end if;
    if exists (
      select 1 from public.successful_adoption
      where adoption_case_id = match_case.id and returned_at is null
    ) then
      raise exception 'Adoption case already finalized';
    end if;
    select * into match_case_status from public.coordinator_status
    where id = match_case.status_id;
    if found and match_case_status.is_closing and match_case_status.key <> 'approved' then
      raise exception 'Adoption case is closed';
    end if;
    select status, retired_at into match_animal_status, match_animal_retired_at
    from public.animals
    where id = (p_payload->>'animal_id')::uuid
    for share;
    if not found then
      raise exception 'Animal not found' using errcode = 'P0002';
    end if;
    -- An archived (retired) animal keeps its last status, so the status check alone let it
    -- through. Archived animals cannot be matched.
    if match_animal_retired_at is not null then
      raise exception 'Archived animal cannot be matched';
    end if;
    if match_animal_status is distinct from 'available'
      and match_animal_status is distinct from 'fostered'
    then
      raise exception 'Animal is not available for matching';
    end if;
    if exists (
      select 1
      from public.animal_match existing
      join public.coordinator_status existing_status
        on existing_status.id = existing.status_id
      where existing.adoption_case_id = match_case.id
        and existing.animal_id = (p_payload->>'animal_id')::uuid
        and (
          existing.is_approved
          or not existing_status.is_closing
          or existing_status.key = 'approved'
        )
    ) then
      raise exception 'Animal already has an active match for this case';
    end if;
    insert into public.animal_match (
      adoption_case_id, animal_id, status_id, is_approved,
      notes, created_by, updated_by
    ) values (
      (p_payload->>'adoption_case_id')::uuid,
      (p_payload->>'animal_id')::uuid,
      linked_status.id,
      linked_status.key = 'approved',
      p_payload->>'notes',
      p_actor_user_id, p_actor_user_id
    )
    returning to_jsonb(animal_match.*) into result;
    action_name := 'animal_match.create';
    audit_detail := jsonb_build_object(
      'adoptionCaseId', result->>'adoption_case_id',
      'animalId', result->>'animal_id',
      'statusId', result->>'status_id',
      'isApproved', result->'is_approved'
    );

  else
    raise exception 'Unsupported adoption coordinator mutation' using errcode = '22023';
  end if;

  insert into public.audit_log (actor_user_id, action, entity, entity_id, detail)
  values (p_actor_user_id, action_name, p_entity, result->>'id', audit_detail);
  return result;
end;
$function$;

revoke all on function public.mutate_adoption_coordinator_with_audit(uuid, text, text, uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.mutate_adoption_coordinator_with_audit(uuid, text, text, uuid, jsonb)
  to service_role;
