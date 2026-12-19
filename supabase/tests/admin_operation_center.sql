begin;

do $$
declare
  admin_actor uuid := gen_random_uuid();
  treasurer_actor uuid := gen_random_uuid();
  staff_actor uuid := gen_random_uuid();
  volunteer_member uuid := gen_random_uuid();
  supporter_one uuid := gen_random_uuid();
  supporter_two uuid := gen_random_uuid();
  supporter_three uuid := gen_random_uuid();
  profile_one uuid := gen_random_uuid();
  case_one uuid := gen_random_uuid();
  stage_one uuid;
  v_operation_id uuid;
  preview jsonb;
  result jsonb;
  listed jsonb;
begin
  insert into auth.users(id, email, email_confirmed_at) values
    (admin_actor, admin_actor || '@fixture.invalid', now()),
    (treasurer_actor, treasurer_actor || '@fixture.invalid', now()),
    (staff_actor, staff_actor || '@fixture.invalid', now()),
    (volunteer_member, volunteer_member || '@fixture.invalid', now());
  insert into public.admin_user(auth_user_id, email, role, status) values
    (admin_actor, admin_actor || '@fixture.invalid', 'admin', 'active'),
    (treasurer_actor, treasurer_actor || '@fixture.invalid', 'treasurer', 'active'),
    (staff_actor, staff_actor || '@fixture.invalid', 'staff', 'active');
  insert into public.supporter(id, name, email, tags) values
    (supporter_one, 'Fixture supporter one', supporter_one || '@fixture.invalid', array['old']),
    (supporter_two, 'Fixture supporter two', supporter_two || '@fixture.invalid', array['old']),
    (supporter_three, 'Fixture supporter three', supporter_three || '@fixture.invalid', array['old']);
  insert into public.volunteer_profile(id, auth_user_id, display_name)
  values(profile_one, volunteer_member, 'Fixture volunteer');

  -- CRM tag: partial apply -> undo discards pending item and reverses only the applied one.
  preview := public.create_crm_tag_bulk_preview(
    admin_actor, array[supporter_one, supporter_two], 'reviewed', repeat('a', 64)
  );
  v_operation_id := (preview ->> 'operationId')::uuid;
  perform public.apply_crm_tag_bulk_item(admin_actor, v_operation_id, supporter_one);

  listed := public.list_admin_bulk_operations(admin_actor, 50);
  if not exists (
    select 1 from jsonb_array_elements(listed) entry
    where entry ->> 'id' = v_operation_id::text
      and entry ->> 'kind' = 'crm_tag'
      and (entry ->> 'pendingCount')::integer = 1
      and (entry ->> 'succeededCount')::integer = 1
      and (entry ->> 'undoSupported')::boolean
      and (entry ->> 'canUndo')::boolean
  ) then
    raise exception 'CRM tag operation summary was not listed correctly: %', listed;
  end if;

  begin
    perform public.undo_crm_tag_bulk_operation(treasurer_actor, v_operation_id);
    raise exception 'Another actor undid a CRM tag operation';
  exception when insufficient_privilege then null;
  end;

  result := public.undo_crm_tag_bulk_operation(admin_actor, v_operation_id);
  if (result ->> 'revertedCount')::integer <> 1
    or (result ->> 'replayed')::boolean
    or (select tags from public.supporter where id = supporter_one) is distinct from array['old']
    or (select tags from public.supporter where id = supporter_two) is distinct from array['old']
    or (select status from public.crm_tag_bulk_item
        where operation_id = v_operation_id and supporter_id = supporter_two) <> 'skipped'
    or (select reason_code from public.crm_tag_bulk_item
        where operation_id = v_operation_id and supporter_id = supporter_two) <> 'operation_undone'
    or (select count(*) from public.audit_log
        where action = 'crm_tag_bulk.undo' and entity_id = v_operation_id::text) <> 1
  then
    raise exception 'CRM tag undo did not restore only the applied row or write audit';
  end if;

  result := public.undo_crm_tag_bulk_operation(admin_actor, v_operation_id);
  if not (result ->> 'replayed')::boolean then
    raise exception 'CRM tag undo retry was not idempotent';
  end if;

  -- A record changed after the batch must block the whole undo.
  preview := public.create_crm_tag_bulk_preview(
    admin_actor, array[supporter_two], 'second', repeat('b', 64)
  );
  v_operation_id := (preview ->> 'operationId')::uuid;
  perform public.apply_crm_tag_bulk_item(admin_actor, v_operation_id, supporter_two);
  update public.supporter set tags = array['manual'] where id = supporter_two;
  begin
    perform public.undo_crm_tag_bulk_operation(admin_actor, v_operation_id);
    raise exception 'Stale CRM tag undo was applied';
  exception when serialization_failure then null;
  end;
  if (select tags from public.supporter where id = supporter_two) is distinct from array['manual'] then
    raise exception 'Conflict undo overwrote newer supporter tags';
  end if;

  -- CRM assignment owner restoration.
  preview := public.create_crm_assignment_bulk_preview(
    admin_actor, array[supporter_three], treasurer_actor, repeat('c', 64)
  );
  v_operation_id := (preview ->> 'operationId')::uuid;
  perform public.apply_crm_assignment_bulk_item(admin_actor, v_operation_id, supporter_three);
  result := public.undo_crm_assignment_bulk_operation(admin_actor, v_operation_id);
  if (result ->> 'revertedCount')::integer <> 1
    or (select crm_assignee_user_id from public.supporter where id = supporter_three) is not null
  then
    raise exception 'CRM follow-up owner undo failed';
  end if;

  -- Volunteer reviewer: remove a newly inserted assignment, then restore a replaced reviewer.
  preview := public.create_volunteer_review_bulk_preview(
    admin_actor, array[profile_one], staff_actor, repeat('d', 64)
  );
  v_operation_id := (preview ->> 'operationId')::uuid;
  perform public.apply_volunteer_review_bulk_item(admin_actor, v_operation_id, profile_one);
  result := public.undo_volunteer_review_bulk_operation(admin_actor, v_operation_id);
  if (result ->> 'revertedCount')::integer <> 1
    or exists(select 1 from public.volunteer_profile_review_assignment where profile_id = profile_one)
  then
    raise exception 'New volunteer reviewer assignment undo failed';
  end if;

  preview := public.create_volunteer_review_bulk_preview(
    admin_actor, array[profile_one], staff_actor, repeat('e', 64)
  );
  perform public.apply_volunteer_review_bulk_item(
    admin_actor, (preview ->> 'operationId')::uuid, profile_one
  );
  preview := public.create_volunteer_review_bulk_preview(
    admin_actor, array[profile_one], admin_actor, repeat('f', 64)
  );
  v_operation_id := (preview ->> 'operationId')::uuid;
  perform public.apply_volunteer_review_bulk_item(admin_actor, v_operation_id, profile_one);
  result := public.undo_volunteer_review_bulk_operation(admin_actor, v_operation_id);
  if (result ->> 'revertedCount')::integer <> 1
    or (select reviewer_user_id from public.volunteer_profile_review_assignment
        where profile_id = profile_one) is distinct from staff_actor
    or (select version from public.volunteer_profile_review_assignment
        where profile_id = profile_one) <> 3
  then
    raise exception 'Replaced volunteer reviewer was not restored';
  end if;

  -- Adoption case owner restoration and stale-version conflict.
  select id into stage_one from public.coordinator_status
  where category = 'adoption_case' and is_active and not is_closing and not is_final
  order by id limit 1;
  if stage_one is null then
    raise exception 'No open adoption stage in fixture database';
  end if;
  insert into public.adoption_case(id, status_id, applicant_name, applicant_phone)
  values(case_one, stage_one, 'Fixture adopter', '90000000');
  preview := public.create_adoption_assignment_bulk_preview(
    admin_actor, array[case_one], staff_actor, stage_one, 0, repeat('1', 64)
  );
  v_operation_id := (preview ->> 'operationId')::uuid;
  perform public.apply_adoption_assignment_bulk_item(admin_actor, v_operation_id, case_one);
  result := public.undo_adoption_assignment_bulk_operation(admin_actor, v_operation_id);
  if (result ->> 'revertedCount')::integer <> 1
    or (select assigned_to from public.adoption_case where id = case_one) is not null
  then
    raise exception 'Adoption owner undo failed';
  end if;

  preview := public.create_adoption_assignment_bulk_preview(
    admin_actor, array[case_one], staff_actor, stage_one, 0, repeat('2', 64)
  );
  v_operation_id := (preview ->> 'operationId')::uuid;
  perform public.apply_adoption_assignment_bulk_item(admin_actor, v_operation_id, case_one);
  update public.adoption_case set assigned_to = assigned_to where id = case_one;
  begin
    perform public.undo_adoption_assignment_bulk_operation(admin_actor, v_operation_id);
    raise exception 'Stale adoption owner undo was applied';
  exception when serialization_failure then null;
  end;
  if (select assigned_to from public.adoption_case where id = case_one) is distinct from staff_actor then
    raise exception 'Conflict adoption undo overwrote the newer owner';
  end if;

  -- Role/domain scoping: treasurer only sees finance; staff only sees sponsorship follow-up.
  insert into public.finance_bank_match_operation(id, actor_user_id, file_sha256)
  values(gen_random_uuid(), treasurer_actor, repeat('3', 64));
  listed := public.list_admin_bulk_operations(treasurer_actor, 50);
  if jsonb_array_length(listed) <> 1
    or listed -> 0 ->> 'kind' <> 'finance_bank_match'
    or (listed -> 0 ->> 'undoSupported')::boolean
  then
    raise exception 'Treasurer operation list was not restricted to finance: %', listed;
  end if;

  insert into public.sponsorship_followup_bulk_operation(
    id, actor_user_id, assignee_user_id, filter_hash
  ) values(gen_random_uuid(), staff_actor, staff_actor, repeat('4', 64));
  listed := public.list_admin_bulk_operations(staff_actor, 50);
  if jsonb_array_length(listed) <> 1
    or listed -> 0 ->> 'kind' <> 'sponsorship_followup'
    or (listed -> 0 ->> 'undoSupported')::boolean
  then
    raise exception 'Staff operation list was not restricted to sponsorship: %', listed;
  end if;

  if jsonb_array_length(public.list_admin_bulk_operations(staff_actor, 50)) <> 1 then
    raise exception 'Staff saw operations created by another actor';
  end if;
end $$;

rollback;
