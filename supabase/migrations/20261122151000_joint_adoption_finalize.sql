-- Round-3 bonded pair (task-32): a staff finalisation records an approved joint placement of two
-- cats atomically, never silently only one of them.
--
-- The public wizard saves the pair as adoption_case.preferences.jointAdoption and, for the linked
-- application, two adoption_application_animal_preference rows (ranks 1/2). A pair-only request
-- has adoption_applications.animal_id = null and adoption_case.requested_animal_id = null.
--
-- A joint placement is two successful_adoption rows for the one case:
--   joint_position = 1  anchor row (rank-1 preference animal, carries adoption_fee_cents)
--   joint_position = 2  linked row (rank-2 preference animal, fee null)
-- Existing single adoptions keep joint_position null and their row id stays the anchor id the
-- finalize contract returns. Return stays per row: each animal's adoption can be returned on its
-- own through the existing record_adoption_return_with_audit, exactly as BUG-33 defined it.

alter table public.successful_adoption
  add column if not exists joint_position smallint;

alter table public.successful_adoption
  drop constraint if exists successful_adoption_joint_position_check;

alter table public.successful_adoption
  add constraint successful_adoption_joint_position_check
  check (joint_position is null or joint_position in (1, 2));

-- One placement per case and a globally unique case number used to be single-column uniques.
-- A pair shares its case number, so keep the number unique on the canonical row of each
-- placement (a single row, or the pair's position-1 anchor) and leave positions to the pair
-- uniques below. The index keeps the historic name so the BUG-40 constraint wording still maps.
alter table public.successful_adoption
  drop constraint if exists successful_adoption_adoption_case_id_key,
  drop constraint if exists successful_adoption_case_number_key;

create unique index if not exists successful_adoption_case_number_key
  on public.successful_adoption (case_number)
  where joint_position is distinct from 2;

create unique index if not exists successful_adoption_case_animal_key
  on public.successful_adoption (adoption_case_id, animal_id);

create unique index if not exists successful_adoption_single_case_key
  on public.successful_adoption (adoption_case_id)
  where joint_position is null;

create unique index if not exists successful_adoption_joint_case_key
  on public.successful_adoption (adoption_case_id, joint_position)
  where joint_position is not null;

-- A placement row never changes case or position; that keeps the deferred group check simple.
create or replace function private.lock_successful_adoption_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.adoption_case_id <> old.adoption_case_id then
    raise exception 'successful_adoption_identity_immutable' using errcode = '23514';
  end if;
  if new.joint_position is distinct from old.joint_position then
    raise exception 'successful_adoption_identity_immutable' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.lock_successful_adoption_identity() from public, anon, authenticated;

drop trigger if exists successful_adoption_identity_immutable on public.successful_adoption;

create trigger successful_adoption_identity_immutable
  before update on public.successful_adoption
  for each row execute function private.lock_successful_adoption_identity();

-- Refuse a committed placement that is not exactly one single row or one 1/2 pair for the case,
-- including a half pair left behind by a delete. Deferred so the finalize inserts can land.
create or replace function private.verify_successful_adoption_group()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_case_id uuid;
  v_joint_rows integer;
  v_total_rows integer;
  v_case_numbers integer;
  v_positions smallint[];
begin
  v_case_id := case when tg_op = 'DELETE' then old.adoption_case_id else new.adoption_case_id end;

  select
    count(*) filter (where joint_position is not null),
    count(*),
    count(distinct case_number),
    array_agg(joint_position order by joint_position) filter (where joint_position is not null)
  into v_joint_rows, v_total_rows, v_case_numbers, v_positions
  from public.successful_adoption
  where adoption_case_id = v_case_id;

  if v_joint_rows = 0 then
    if v_total_rows > 1 then
      raise exception 'successful_adoption_group_invalid' using errcode = '23514';
    end if;
  elsif v_joint_rows <> 2
    or v_total_rows <> 2
    or v_case_numbers <> 1
    or coalesce(v_positions, '{}'::smallint[]) <> array[1, 2]::smallint[]
  then
    raise exception 'successful_adoption_group_invalid' using errcode = '23514';
  end if;

  return null;
end;
$$;

revoke all on function private.verify_successful_adoption_group() from public, anon, authenticated;

drop trigger if exists successful_adoption_group_check on public.successful_adoption;

create constraint trigger successful_adoption_group_check
  after insert or update or delete on public.successful_adoption
  deferrable initially deferred
  for each row execute function private.verify_successful_adoption_group();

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
        and animal_match.animal_id = v_animal_id;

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
    select 1 from public.successful_adoption where adoption_case_id = p_adoption_case_id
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
