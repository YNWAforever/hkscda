begin;

do $$
declare
  admin_actor uuid := gen_random_uuid();
  staff_actor uuid := gen_random_uuid();
  staff_target uuid := gen_random_uuid();
  treasurer_actor uuid := gen_random_uuid();
  disabled_staff uuid := gen_random_uuid();
  stage_one uuid;
  followup_status uuid;
  case_unassigned uuid := gen_random_uuid();
  case_admin uuid := gen_random_uuid();
  case_disabled uuid := gen_random_uuid();
  case_overdue uuid := gen_random_uuid();
  case_race uuid := gen_random_uuid();
  sup_unassigned uuid := gen_random_uuid();
  sup_disabled uuid := gen_random_uuid();
  sup_active uuid := gen_random_uuid();
  sup_deleted uuid := gen_random_uuid();
  sup_for_pledges uuid := gen_random_uuid();
  pledge_unassigned uuid := gen_random_uuid();
  pledge_disabled uuid := gen_random_uuid();
  pledge_active uuid := gen_random_uuid();
  cov jsonb;
  adoption jsonb;
  supporter jsonb;
  sponsorship jsonb;
  crm_result jsonb;
  preview jsonb;
  applied jsonb;
  op uuid;
  expected_open int;
  expected_unassigned int;
  expected_inactive int;
begin
  insert into auth.users(id, email, email_confirmed_at) values
    (admin_actor, admin_actor || '@fixture.invalid', now()),
    (staff_actor, staff_actor || '@fixture.invalid', now()),
    (staff_target, staff_target || '@fixture.invalid', now()),
    (treasurer_actor, treasurer_actor || '@fixture.invalid', now()),
    (disabled_staff, disabled_staff || '@fixture.invalid', now());
  insert into public.admin_user(auth_user_id, email, role, status) values
    (admin_actor, admin_actor || '@fixture.invalid', 'admin', 'active'),
    (staff_actor, staff_actor || '@fixture.invalid', 'staff', 'active'),
    (staff_target, staff_target || '@fixture.invalid', 'staff', 'active'),
    (treasurer_actor, treasurer_actor || '@fixture.invalid', 'treasurer', 'active'),
    (disabled_staff, disabled_staff || '@fixture.invalid', 'staff', 'disabled');

  select id into stage_one from public.coordinator_status
  where category = 'adoption_case' and is_active and not is_closing and not is_final
  order by sort_order, id limit 1;
  select id into followup_status from public.coordinator_status
  where category = 'followup' and is_active
  order by sort_order, id limit 1;
  if stage_one is null or followup_status is null then
    raise exception 'Fixture coordinator statuses missing';
  end if;

  insert into public.adoption_case(id, status_id, applicant_name, applicant_phone, assigned_to, created_at)
  values
    (case_unassigned, stage_one, 'Fixture unassigned name', '90000001', null, now() - interval '5 days'),
    (case_admin, stage_one, 'Fixture admin name', '90000002', admin_actor, now() - interval '4 days'),
    (case_disabled, stage_one, 'Fixture disabled name', '90000003', disabled_staff, now() - interval '3 days'),
    (case_overdue, stage_one, 'Fixture overdue name', '90000004', disabled_staff, now() - interval '2 days'),
    (case_race, stage_one, 'Fixture race name', '90000005', disabled_staff, now() - interval '1 day');
  insert into public.adoption_followup(adoption_case_id, status_id, title, due_at)
  values (case_overdue, followup_status, 'Fixture overdue follow-up', now() - interval '1 day');

  insert into public.supporter(id, name, email, crm_assignee_user_id, deleted_at) values
    (sup_unassigned, 'Fixture supporter unassigned', sup_unassigned || '@fixture.invalid', null, null),
    (sup_disabled, 'Fixture supporter disabled', sup_disabled || '@fixture.invalid', disabled_staff, null),
    (sup_active, 'Fixture supporter active', sup_active || '@fixture.invalid', treasurer_actor, null),
    (sup_deleted, 'Fixture supporter deleted', sup_deleted || '@fixture.invalid', null, now()),
    (sup_for_pledges, 'Fixture pledge supporter', sup_for_pledges || '@fixture.invalid', null, null);
  insert into public.sponsorship_pledge(id, supporter_id, monthly_tier, amount_cents, language, status, followup_assignee_user_id) values
    (pledge_unassigned, sup_for_pledges, '100', 10000, 'zh-HK', 'needs_followup', null),
    (pledge_disabled, sup_for_pledges, '100', 10000, 'zh-HK', 'needs_followup', disabled_staff),
    (pledge_active, sup_for_pledges, '100', 10000, 'zh-HK', 'active', null);

  -- 14A coverage: admin sees all domains, counts only and no record titles.
  cov := public.admin_team_coverage(admin_actor);
  if jsonb_array_length(cov->'domains') <> 3 then
    raise exception 'Admin coverage should include three domains: %', cov;
  end if;
  select value into adoption from jsonb_array_elements(cov->'domains') where value->>'domain' = 'adoption';
  select value into supporter from jsonb_array_elements(cov->'domains') where value->>'domain' = 'supporter';
  select value into sponsorship from jsonb_array_elements(cov->'domains') where value->>'domain' = 'sponsorship';

  select count(*)::int into expected_open from public.adoption_case where closed_at is null;
  select count(*)::int into expected_unassigned from public.adoption_case
  where closed_at is null and assigned_to is null;
  select count(*)::int into expected_inactive
  from public.adoption_case c
  left join public.admin_user a on a.auth_user_id = c.assigned_to
  left join auth.users u on u.id = c.assigned_to
  where c.closed_at is null and c.assigned_to is not null
    and not (
      coalesce(a.status, '') = 'active'
      and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until <= now())
    );
  if (adoption->>'totalOpenCount')::int <> expected_open
    or (adoption->>'unassignedCount')::int <> expected_unassigned
    or (adoption->>'inactiveAssignedCount')::int <> expected_inactive
    or (adoption->>'overdueCount')::int < 1
    or (adoption->>'handoffAllowed')::boolean is not true
  then
    raise exception 'Adoption coverage counts wrong: %', adoption;
  end if;
  if not exists (
    select 1 from jsonb_array_elements(adoption->'owners') owner
    where owner->>'ownerId' = disabled_staff::text
      and owner->>'accountState' = 'disabled'
      and (owner->>'count')::int >= 2
      and (owner->>'overdueCount')::int >= 1
  ) then
    raise exception 'Disabled owner row missing from adoption coverage: %', adoption->'owners';
  end if;
  if (supporter->>'totalCount')::int <> (select count(*)::int from public.supporter where deleted_at is null)
    or (supporter->>'unassignedCount')::int <> (
      select count(*)::int from public.supporter where deleted_at is null and crm_assignee_user_id is null
    )
    or (supporter->>'handoffAllowed')::boolean is not true
  then
    raise exception 'Supporter coverage counts wrong: %', supporter;
  end if;
  if (sponsorship->>'totalOpenCount')::int <> (
      select count(*)::int from public.sponsorship_pledge where status = 'needs_followup'
    )
    or (sponsorship->>'unassignedCount')::int <> (
      select count(*)::int from public.sponsorship_pledge
      where status = 'needs_followup' and followup_assignee_user_id is null
    )
    or (sponsorship->>'handoffAllowed')::boolean is not true
  then
    raise exception 'Sponsorship coverage counts wrong: %', sponsorship;
  end if;
  if cov::text like '%Fixture unassigned name%'
    or cov::text like '%Fixture overdue follow-up%'
    or cov::text like '%Fixture supporter%'
  then
    raise exception 'Coverage leaked a record title or supporter detail';
  end if;

  -- Role scoping: staff sees adoption (read-only handoff) and sponsorship; treasurer sees
  -- supporter (handoff) and sponsorship (read-only).
  cov := public.admin_team_coverage(staff_actor);
  if exists (select 1 from jsonb_array_elements(cov->'domains') d where d->>'domain' = 'supporter')
    or not exists (
      select 1 from jsonb_array_elements(cov->'domains') d
      where d->>'domain' = 'adoption' and (d->>'handoffAllowed')::boolean = false
    )
    or not exists (
      select 1 from jsonb_array_elements(cov->'domains') d
      where d->>'domain' = 'sponsorship' and (d->>'handoffAllowed')::boolean = true
    )
  then
    raise exception 'Staff coverage scoping wrong: %', cov;
  end if;
  cov := public.admin_team_coverage(treasurer_actor);
  if exists (select 1 from jsonb_array_elements(cov->'domains') d where d->>'domain' = 'adoption')
    or not exists (
      select 1 from jsonb_array_elements(cov->'domains') d
      where d->>'domain' = 'supporter' and (d->>'handoffAllowed')::boolean = true
    )
    or not exists (
      select 1 from jsonb_array_elements(cov->'domains') d
      where d->>'domain' = 'sponsorship' and (d->>'handoffAllowed')::boolean = false
    )
  then
    raise exception 'Treasurer coverage scoping wrong: %', cov;
  end if;
  begin
    perform public.admin_team_coverage(gen_random_uuid());
    raise exception 'Unknown actor reached coverage';
  exception when insufficient_privilege then null;
  end;

  -- Allowlisted CRM owner filter.
  crm_result := public.crm_read_supporters(
    jsonb_build_object('owner', 'user', 'ownerUser', disabled_staff::text), 0, 100, false
  );
  if (crm_result->>'total')::int <> (
    select count(*)::int from public.supporter
    where deleted_at is null and crm_assignee_user_id = disabled_staff
  ) then
    raise exception 'CRM owner filter returned wrong total: %', crm_result->>'total';
  end if;
  crm_result := public.crm_read_supporters(jsonb_build_object('owner', 'unassigned'), 0, 100, false);
  if (crm_result->>'total')::int <> (
    select count(*)::int from public.supporter
    where deleted_at is null and crm_assignee_user_id is null
  ) then
    raise exception 'CRM unassigned filter returned wrong total: %', crm_result->>'total';
  end if;

  -- 14B CRM handoff: staff forbidden, treasurer previews unassigned and applies once.
  begin
    perform public.create_crm_assignment_handoff_preview(
      staff_actor, '{}'::uuid[], true, admin_actor, repeat('a', 64)
    );
    raise exception 'Staff reached CRM handoff preview';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.create_crm_assignment_handoff_preview(
      treasurer_actor, '{}'::uuid[], true, admin_actor, 'bad-hash'
    );
    raise exception 'Invalid hash reached CRM handoff preview';
  exception when invalid_parameter_value then null;
  end;
  preview := public.create_crm_assignment_handoff_preview(
    treasurer_actor, '{}'::uuid[], true, admin_actor, repeat('a', 64)
  );
  op := (preview->>'operationId')::uuid;
  if not exists (
    select 1 from jsonb_array_elements(preview->'items') i
    where i->>'entityId' = sup_unassigned::text
      and i->>'status' = 'pending'
      and i->>'beforeAssignee' is null
      and i->>'afterAssignee' = admin_actor::text
  ) then
    raise exception 'Unassigned supporter missing from CRM handoff preview: %', preview;
  end if;
  if exists (
    select 1 from jsonb_array_elements(preview->'items') i
    where i->>'entityId' = sup_deleted::text
  ) then
    raise exception 'Deleted supporter appeared in CRM handoff preview';
  end if;
  applied := public.apply_crm_assignment_bulk_item(treasurer_actor, op, sup_unassigned);
  if applied->>'status' <> 'succeeded'
    or (select crm_assignee_user_id from public.supporter where id = sup_unassigned) is distinct from admin_actor
  then
    raise exception 'CRM handoff apply failed: %', applied;
  end if;
  if public.apply_crm_assignment_bulk_item(treasurer_actor, op, sup_unassigned) ->> 'status' <> 'succeeded'
    or (
      select count(*) from public.audit_log
      where action = 'supporter.assign_crm_followup' and entity_id = sup_unassigned::text
    ) <> 1
  then
    raise exception 'CRM handoff apply replayed a second owner change';
  end if;
  preview := public.create_crm_assignment_handoff_preview(
    treasurer_actor, array[disabled_staff], false, admin_actor, repeat('b', 64)
  );
  if not exists (
    select 1 from jsonb_array_elements(preview->'items') i
    where i->>'entityId' = sup_disabled::text
      and i->>'beforeAssignee' = disabled_staff::text
  ) or exists (
    select 1 from jsonb_array_elements(preview->'items') i
    where i->>'entityId' = sup_unassigned::text
  ) then
    raise exception 'CRM owner source was not scoped correctly: %', preview;
  end if;
  begin
    perform public.create_crm_assignment_handoff_preview(
      treasurer_actor, '{}'::uuid[], false, admin_actor, repeat('c', 64)
    );
    raise exception 'Empty CRM handoff source reached preview';
  exception when no_data_found or invalid_parameter_value then null;
  end;

  -- 14B adoption handoff: admin only, per stage, source matched, apply fences intact.
  begin
    perform public.create_adoption_assignment_handoff_preview(
      staff_actor, '{}'::uuid[], true, staff_target, stage_one, 0, repeat('a', 64)
    );
    raise exception 'Staff reached adoption handoff preview';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.create_adoption_assignment_handoff_preview(
      admin_actor, '{}'::uuid[], false, staff_target, stage_one, 0, repeat('a', 64)
    );
    raise exception 'Empty adoption handoff source reached preview';
  exception when invalid_parameter_value then null;
  end;
  preview := public.create_adoption_assignment_handoff_preview(
    admin_actor, '{}'::uuid[], true, staff_target, stage_one, 0, repeat('d', 64)
  );
  op := (preview->>'operationId')::uuid;
  if not exists (
    select 1 from jsonb_array_elements(preview->'items') i
    where i->>'entityId' = case_unassigned::text
      and i->>'status' = 'pending'
      and i->>'beforeAssignee' is null
      and i->>'afterAssignee' = staff_target::text
  ) then
    raise exception 'Unassigned adoption case missing from handoff preview: %', preview;
  end if;
  applied := public.apply_adoption_assignment_bulk_item(admin_actor, op, case_unassigned);
  if applied->>'status' <> 'succeeded'
    or (select assigned_to from public.adoption_case where id = case_unassigned) is distinct from staff_target
    or (select status_id from public.adoption_case where id = case_unassigned) is distinct from stage_one
    or (select closed_at from public.adoption_case where id = case_unassigned) is not null
  then
    raise exception 'Adoption handoff apply changed more than the owner: %', applied;
  end if;
  preview := public.create_adoption_assignment_handoff_preview(
    admin_actor, array[disabled_staff], false, staff_target, stage_one, 3650, repeat('e', 64)
  );
  if not exists (
    select 1 from jsonb_array_elements(preview->'items') i
    where i->>'entityId' = case_disabled::text
      and i->>'status' = 'skipped'
      and i->>'reasonCode' = 'too_recent'
  ) then
    raise exception 'Too-recent adoption case was not listed as skipped: %', preview;
  end if;
  -- A preview from an owner who no longer owns matching open cases finds nothing; a stale
  -- list of ids is never trusted.
  update public.adoption_case set assigned_to = staff_target where id = case_admin;
  begin
    preview := public.create_adoption_assignment_handoff_preview(
      admin_actor, array[admin_actor], false, staff_target, stage_one, 0, repeat('f', 64)
    );
    if exists (
      select 1 from jsonb_array_elements(preview->'items') i
      where i->>'entityId' = case_admin::text
    ) then
      raise exception 'Moved adoption case still matched its stale source owner';
    end if;
  exception when no_data_found then null;
  end;
  -- Apply conflict fence: owner changed after preview must not be overwritten.
  preview := public.create_adoption_assignment_handoff_preview(
    admin_actor, array[disabled_staff], false, staff_target, stage_one, 0, repeat('1', 64)
  );
  op := (preview->>'operationId')::uuid;
  update public.adoption_case set assigned_to = treasurer_actor where id = case_disabled;
  applied := public.apply_adoption_assignment_bulk_item(admin_actor, op, case_disabled);
  if applied->>'status' <> 'conflict'
    or applied->>'reasonCode' <> 'version_changed'
    or (select assigned_to from public.adoption_case where id = case_disabled) is distinct from treasurer_actor
  then
    raise exception 'Stale adoption handoff overwrote a newer owner: %', applied;
  end if;
  update public.adoption_case set assigned_to = disabled_staff where id = case_disabled;

  -- Source-ownership race: move a case to another owner while the legacy preview snapshot is
  -- being created. The guided preview must reclassify the pending item as source_changed
  -- before anything can be applied, so another owner's case is never moved.
  perform set_config('handoff_race.case_id', case_race::text, true);
  perform set_config('handoff_race.owner_id', treasurer_actor::text, true);
  create function pg_temp.handoff_race_owner() returns trigger language plpgsql as $race$
  declare
    v_case uuid := nullif(current_setting('handoff_race.case_id', true), '')::uuid;
  begin
    if v_case is not null then
      update public.adoption_case
      set assigned_to = current_setting('handoff_race.owner_id', true)::uuid
      where id = v_case;
      perform set_config('handoff_race.case_id', '', true);
    end if;
    return new;
  end;
  $race$;
  create trigger handoff_race_owner_trigger
  after insert on public.adoption_assignment_bulk_operation
  for each row execute function pg_temp.handoff_race_owner();
  preview := public.create_adoption_assignment_handoff_preview(
    admin_actor, array[disabled_staff], false, staff_target, stage_one, 0, repeat('4', 64)
  );
  drop trigger handoff_race_owner_trigger on public.adoption_assignment_bulk_operation;
  if not exists (
    select 1 from jsonb_array_elements(preview->'items') i
    where i->>'entityId' = case_race::text
      and i->>'status' = 'skipped'
      and i->>'reasonCode' = 'source_changed'
      and i->>'beforeAssignee' = treasurer_actor::text
  ) then
    raise exception 'Source-changed case was not skipped in the guided preview: %', preview;
  end if;
  if (select assigned_to from public.adoption_case where id = case_race) is distinct from treasurer_actor then
    raise exception 'Race fixture did not change the case owner';
  end if;
  if not exists (
    select 1 from public.audit_log
    where action = 'admin_handoff.preview'
      and entity_id = preview->>'operationId'
      and (detail->>'sourceChangedCount')::int >= 1
  ) then
    raise exception 'Handoff audit did not record the source-changed count';
  end if;

  -- 14B sponsorship handoff: staff/admin only, needs_followup scope only.
  begin
    perform public.create_sponsorship_followup_handoff_preview(
      treasurer_actor, '{}'::uuid[], true, staff_target, repeat('a', 64)
    );
    raise exception 'Treasurer reached sponsorship handoff preview';
  exception when insufficient_privilege then null;
  end;
  preview := public.create_sponsorship_followup_handoff_preview(
    staff_actor, array[disabled_staff], false, staff_target, repeat('2', 64)
  );
  op := (preview->>'operationId')::uuid;
  if not exists (
    select 1 from jsonb_array_elements(preview->'items') i
    where i->>'entityId' = pledge_disabled::text
      and i->>'status' = 'pending'
      and i->>'beforeAssignee' = disabled_staff::text
      and i->>'afterAssignee' = staff_target::text
  ) or exists (
    select 1 from jsonb_array_elements(preview->'items') i
    where i->>'entityId' = pledge_active::text
  ) then
    raise exception 'Sponsorship handoff preview scope wrong: %', preview;
  end if;
  applied := public.apply_sponsorship_followup_bulk_item(staff_actor, op, pledge_disabled);
  if applied->>'status' <> 'succeeded'
    or (select followup_assignee_user_id from public.sponsorship_pledge where id = pledge_disabled) is distinct from staff_target
    or (select status from public.sponsorship_pledge where id = pledge_disabled) <> 'needs_followup'
  then
    raise exception 'Sponsorship handoff apply changed more than the owner: %', applied;
  end if;
  preview := public.create_sponsorship_followup_handoff_preview(
    admin_actor, '{}'::uuid[], true, staff_actor, repeat('3', 64)
  );
  if not exists (
    select 1 from jsonb_array_elements(preview->'items') i
    where i->>'entityId' = pledge_unassigned::text and i->>'status' = 'pending'
  ) or exists (
    select 1 from jsonb_array_elements(preview->'items') i
    where i->>'entityId' = pledge_active::text
  ) then
    raise exception 'Sponsorship unassigned handoff scope wrong: %', preview;
  end if;
end $$;

rollback;
