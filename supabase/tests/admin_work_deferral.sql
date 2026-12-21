begin;

do $$
declare
  admin_actor uuid := gen_random_uuid();
  staff_actor uuid := gen_random_uuid();
  other_staff uuid := gen_random_uuid();
  treasurer_actor uuid := gen_random_uuid();
  disabled_staff uuid := gen_random_uuid();
  open_status uuid;
  closed_status uuid;
  case_status uuid;
  hk_today date;
  v_until timestamptz;
  v_until_two timestamptz;
  v_until_three timestamptz;
  v_until_thirty timestamptz;
  v_today_midnight timestamptz;
  v_until_thirty_one timestamptz;
  c_main uuid := gen_random_uuid();
  c_closed uuid := gen_random_uuid();
  c_to_close uuid := gen_random_uuid();
  f_normal uuid;
  f_low uuid;
  f_due_soon uuid;
  f_high uuid;
  f_urgent uuid;
  f_closed_status uuid;
  f_completed uuid;
  f_other_assignee uuid := gen_random_uuid();
  f_case_closed uuid;
  f_due_change uuid;
  f_due_soon_change uuid;
  f_status_close uuid;
  f_complete uuid;
  f_case_close uuid;
  f_expired uuid;
  f_deleted uuid;
  v_snapshot jsonb;
  v_result jsonb;
  v_audit_count integer;
  v_read jsonb;
begin
  insert into auth.users(id, email, email_confirmed_at) values
    (admin_actor, admin_actor || '@fixture.invalid', now()),
    (staff_actor, staff_actor || '@fixture.invalid', now()),
    (other_staff, other_staff || '@fixture.invalid', now()),
    (treasurer_actor, treasurer_actor || '@fixture.invalid', now()),
    (disabled_staff, disabled_staff || '@fixture.invalid', now());
  insert into public.admin_user(auth_user_id, email, role, status) values
    (admin_actor, admin_actor || '@fixture.invalid', 'admin', 'active'),
    (staff_actor, staff_actor || '@fixture.invalid', 'staff', 'active'),
    (other_staff, other_staff || '@fixture.invalid', 'staff', 'active'),
    (treasurer_actor, treasurer_actor || '@fixture.invalid', 'treasurer', 'active'),
    (disabled_staff, disabled_staff || '@fixture.invalid', 'staff', 'disabled');

  select id into open_status from public.coordinator_status
  where category = 'followup' and is_active and not is_closing and not is_final
  order by sort_order, id limit 1;
  select id into closed_status from public.coordinator_status
  where category = 'followup' and (is_closing or is_final)
  order by sort_order, id limit 1;
  select id into case_status from public.coordinator_status
  where category = 'adoption_case' and is_active and not is_closing and not is_final
  order by sort_order, id limit 1;
  if open_status is null or closed_status is null or case_status is null then
    raise exception 'Fixture coordinator statuses missing';
  end if;

  hk_today := pg_catalog.timezone('Asia/Hong_Kong', pg_catalog.now())::date;
  v_until := pg_catalog.timezone('Asia/Hong_Kong', (hk_today + 2) + time '09:00');
  v_until_two := pg_catalog.timezone('Asia/Hong_Kong', (hk_today + 3) + time '09:00');
  v_until_three := pg_catalog.timezone('Asia/Hong_Kong', (hk_today + 4) + time '09:00');
  v_until_thirty := pg_catalog.timezone('Asia/Hong_Kong', (hk_today + 30) + time '09:00');
  v_today_midnight := pg_catalog.timezone('Asia/Hong_Kong', hk_today::timestamp);
  v_until_thirty_one := pg_catalog.timezone(
    'Asia/Hong_Kong', (hk_today + 31) + time '09:00'
  );

  insert into public.adoption_case(id, status_id, applicant_name, applicant_phone, assigned_to)
  values
    (c_main, case_status, 'Fixture deferral case', '90000101', staff_actor),
    (c_closed, case_status, 'Fixture closed case', '90000102', staff_actor),
    (c_to_close, case_status, 'Fixture case to close', '90000103', staff_actor);
  update public.adoption_case set closed_at = now() - interval '1 day' where id = c_closed;

  insert into public.adoption_followup(
    adoption_case_id, status_id, title, assigned_to, priority, due_at
  ) values (c_main, open_status, 'Normal follow-up', staff_actor::text, 'normal', null)
  returning id into f_normal;
  insert into public.adoption_followup(
    adoption_case_id, status_id, title, assigned_to, priority, due_at
  ) values (
    c_main, open_status, 'Low follow-up', staff_actor || '@fixture.invalid', 'low',
    now() + interval '3 days'
  ) returning id into f_low;
  insert into public.adoption_followup(
    adoption_case_id, status_id, title, assigned_to, priority, due_at
  ) values (
    c_main, open_status, 'Due soon follow-up', staff_actor::text, 'normal',
    now() + interval '12 hours'
  ) returning id into f_due_soon;
  insert into public.adoption_followup(
    adoption_case_id, status_id, title, assigned_to, priority
  ) values (c_main, open_status, 'High follow-up', staff_actor::text, 'high')
  returning id into f_high;
  insert into public.adoption_followup(
    adoption_case_id, status_id, title, assigned_to, priority
  ) values (c_main, open_status, 'Urgent follow-up', staff_actor::text, 'urgent')
  returning id into f_urgent;
  insert into public.adoption_followup(
    adoption_case_id, status_id, title, assigned_to, priority
  ) values (c_main, closed_status, 'Closed status follow-up', staff_actor::text, 'normal')
  returning id into f_closed_status;
  insert into public.adoption_followup(
    adoption_case_id, status_id, title, assigned_to, priority, completed_at
  ) values (c_main, open_status, 'Completed follow-up', staff_actor::text, 'normal', now())
  returning id into f_completed;
  insert into public.adoption_followup(
    adoption_case_id, status_id, title, assigned_to, priority
  ) values (c_main, open_status, 'Other assignee follow-up', other_staff::text, 'normal')
  returning id into f_other_assignee;
  insert into public.adoption_followup(
    adoption_case_id, status_id, title, assigned_to, priority
  ) values (c_closed, open_status, 'Closed case follow-up', staff_actor::text, 'normal')
  returning id into f_case_closed;
  insert into public.adoption_followup(
    adoption_case_id, status_id, title, assigned_to, priority
  ) values (c_main, open_status, 'Due change follow-up', staff_actor::text, 'normal')
  returning id into f_due_change;
  insert into public.adoption_followup(
    adoption_case_id, status_id, title, assigned_to, priority
  ) values (c_main, open_status, 'Due soon change follow-up', staff_actor::text, 'normal')
  returning id into f_due_soon_change;
  insert into public.adoption_followup(
    adoption_case_id, status_id, title, assigned_to, priority
  ) values (c_main, open_status, 'Status close follow-up', staff_actor::text, 'normal')
  returning id into f_status_close;
  insert into public.adoption_followup(
    adoption_case_id, status_id, title, assigned_to, priority
  ) values (c_main, open_status, 'Complete follow-up', staff_actor::text, 'normal')
  returning id into f_complete;
  insert into public.adoption_followup(
    adoption_case_id, status_id, title, assigned_to, priority
  ) values (c_to_close, open_status, 'Case close follow-up', staff_actor::text, 'normal')
  returning id into f_case_close;
  insert into public.adoption_followup(
    adoption_case_id, status_id, title, assigned_to, priority
  ) values (c_main, open_status, 'Expired deferral follow-up', staff_actor::text, 'normal')
  returning id into f_expired;
  insert into public.adoption_followup(
    adoption_case_id, status_id, title, assigned_to, priority
  ) values (c_main, open_status, 'Deleted follow-up', staff_actor::text, 'normal')
  returning id into f_deleted;

  select to_jsonb(f) into v_snapshot from public.adoption_followup f where f.id = f_normal;

  -- Set, retry and update: strictly personal metadata, no change to the follow-up.
  v_result := public.set_admin_work_deferral(
    staff_actor, f_normal, v_until, 'Waiting for reply'
  );
  if (v_result->>'deferred')::boolean is not true
    or (v_result->>'deferredUntil')::timestamptz <> v_until
  then
    raise exception 'Set deferral response wrong: %', v_result;
  end if;
  select count(*) into v_audit_count from public.audit_log
  where action = 'admin_work_deferral.set' and entity_id = f_normal::text;
  if v_audit_count <> 1 then
    raise exception 'Set deferral did not write exactly one audit row: %', v_audit_count;
  end if;
  if (select to_jsonb(f) from public.adoption_followup f where f.id = f_normal)
      is distinct from v_snapshot
  then
    raise exception 'Deferral changed the follow-up record';
  end if;

  v_result := public.set_admin_work_deferral(
    staff_actor, f_normal, v_until, '  Waiting for reply  '
  );
  select count(*) into v_audit_count from public.audit_log
  where action = 'admin_work_deferral.set' and entity_id = f_normal::text;
  if v_audit_count <> 1 then
    raise exception 'Idempotent retry wrote another audit row: %', v_audit_count;
  end if;

  v_result := public.set_admin_work_deferral(
    staff_actor, f_normal, v_until_two, 'Waiting for adopter'
  );
  select count(*) into v_audit_count from public.audit_log
  where action = 'admin_work_deferral.set' and entity_id = f_normal::text;
  if v_audit_count <> 2 then
    raise exception 'Changing a deferral did not write an audit row: %', v_audit_count;
  end if;
  if not exists (
    select 1 from public.audit_log
    where action = 'admin_work_deferral.set'
      and entity_id = f_normal::text
      and detail->'before'->>'reason' = 'Waiting for reply'
      and detail->>'reason' = 'Waiting for adopter'
  ) then
    raise exception 'Deferral audit before/after values are missing';
  end if;

  -- The maximum date is accepted and restored without a new reason.
  v_result := public.set_admin_work_deferral(
    staff_actor, f_low, v_until_thirty, 'Maximum date check'
  );
  if (v_result->>'deferred')::boolean is not true then
    raise exception 'Maximum deferral date was rejected: %', v_result;
  end if;
  v_result := public.set_admin_work_deferral(staff_actor, f_low, null, null);
  if (v_result->>'cleared')::boolean is not true then
    raise exception 'Restore did not clear the reminder: %', v_result;
  end if;

  -- Validation and authorization fences.
  begin
    perform public.set_admin_work_deferral(staff_actor, f_low, v_until, '   ');
    raise exception 'Blank reason was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.set_admin_work_deferral(staff_actor, f_low, v_until, repeat('x', 501));
    raise exception 'Oversized reason was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.set_admin_work_deferral(staff_actor, f_low, v_today_midnight, 'Today');
    raise exception 'Same-day date was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.set_admin_work_deferral(
      staff_actor, f_low, v_until_thirty_one, 'Too far'
    );
    raise exception 'Date beyond 30 days was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.set_admin_work_deferral(staff_actor, f_due_soon, v_until, 'Due soon');
    raise exception 'Due-soon follow-up was deferred';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.set_admin_work_deferral(staff_actor, f_high, v_until, 'High');
    raise exception 'High-priority follow-up was deferred';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.set_admin_work_deferral(staff_actor, f_urgent, v_until, 'Urgent');
    raise exception 'Urgent follow-up was deferred';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.set_admin_work_deferral(staff_actor, f_closed_status, v_until, 'Closed');
    raise exception 'Closed follow-up was deferred';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.set_admin_work_deferral(staff_actor, f_completed, v_until, 'Completed');
    raise exception 'Completed follow-up was deferred';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.set_admin_work_deferral(staff_actor, f_case_closed, v_until, 'Closed case');
    raise exception 'Closed-case follow-up was deferred';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.set_admin_work_deferral(staff_actor, f_other_assignee, v_until, 'Other');
    raise exception 'Another assignee follow-up was deferred';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_admin_work_deferral(other_staff, f_normal, v_until, 'Other staff');
    raise exception 'Another staff member deferred a reminder';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_admin_work_deferral(treasurer_actor, f_low, v_until, 'Treasurer');
    raise exception 'Treasurer deferred a reminder';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_admin_work_deferral(disabled_staff, f_low, v_until, 'Disabled');
    raise exception 'Disabled staff deferred a reminder';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_admin_work_deferral(gen_random_uuid(), f_low, v_until, 'Unknown');
    raise exception 'Unknown actor deferred a reminder';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_admin_work_deferral(staff_actor, null, v_until, 'Null item');
    raise exception 'Null follow-up id was accepted';
  exception when invalid_parameter_value then null;
  end;

  -- Clearing only touches the caller's own row, even for an item owned by someone else.
  perform public.set_admin_work_deferral(staff_actor, f_low, v_until_three, 'Own reminder');
  v_result := public.set_admin_work_deferral(other_staff, f_low, null, null);
  if (v_result->>'cleared')::boolean is not false
    or not exists (
      select 1 from public.admin_work_deferral
      where actor_user_id = staff_actor and item_id = f_low
    )
  then
    raise exception 'Another actor cleared a reminder they did not own: %', v_result;
  end if;
  v_result := public.set_admin_work_deferral(staff_actor, f_low, null, null);
  if (v_result->>'cleared')::boolean is not true then
    raise exception 'Owner restore did not clear the reminder: %', v_result;
  end if;
  select count(*) into v_audit_count from public.audit_log
  where action = 'admin_work_deferral.cleared' and entity_id = f_low::text;
  if v_audit_count < 1 then
    raise exception 'Restore audit row missing: %', v_audit_count;
  end if;

  -- Reads expose active and deferred collections separately and fail closed for other roles.
  v_read := public.admin_personal_assigned_followups(staff_actor, 10);
  if not exists (
    select 1 from jsonb_array_elements(v_read->'deferredItems') item
    where item->>'id' = f_normal::text
      and item->>'title' = 'Normal follow-up'
      and (item->>'deferredUntil')::timestamptz = v_until_two
  ) then
    raise exception 'Deferred item missing from personal read: %', v_read;
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_read->'activeItems') item
    where item->>'id' = f_normal::text
  ) then
    raise exception 'Deferred item leaked into active personal work: %', v_read;
  end if;
  begin
    perform public.admin_personal_assigned_followups(treasurer_actor, 3);
    raise exception 'Treasurer read the adoption deferral list';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_personal_assigned_followups(disabled_staff, 3);
    raise exception 'Disabled staff read the adoption deferral list';
  exception when insufficient_privilege then null;
  end;

  -- Reassignment, priority, due date, status, completion, case closure and deletion release
  -- reminders automatically with a reason.
  update public.adoption_followup set assigned_to = other_staff::text where id = f_normal;
  if not exists (
    select 1 from public.admin_work_deferral
    where actor_user_id = staff_actor and item_id = f_normal
      and returned_reason = 'reassigned' and returned_at is not null
  ) then
    raise exception 'Reassignment did not release the reminder';
  end if;
  v_read := public.admin_personal_assigned_followups(staff_actor, 10);
  if exists (
    select 1 from jsonb_array_elements(v_read->'deferredItems') item
    where item->>'id' = f_normal::text
  ) or not exists (
    select 1 from jsonb_array_elements(v_read->'returnedItems') item
    where item->>'id' = f_normal::text
      and item->>'returnReason' = 'reassigned'
      and item->>'title' is null
  ) then
    raise exception 'Reassigned reminder state wrong: %', v_read;
  end if;

  perform public.set_admin_work_deferral(staff_actor, f_due_change, v_until, 'Will change due');
  update public.adoption_followup set due_at = now() + interval '4 days' where id = f_due_change;
  if not exists (
    select 1 from public.admin_work_deferral
    where actor_user_id = staff_actor and item_id = f_due_change
      and returned_reason = 'due_changed'
  ) then
    raise exception 'Due-date change did not release the reminder';
  end if;

  perform public.set_admin_work_deferral(staff_actor, f_due_soon_change, v_until, 'Will be soon');
  update public.adoption_followup set due_at = now() + interval '12 hours' where id = f_due_soon_change;
  if not exists (
    select 1 from public.admin_work_deferral
    where actor_user_id = staff_actor and item_id = f_due_soon_change
      and returned_reason = 'due_soon'
  ) then
    raise exception 'Near-due change did not release the reminder';
  end if;

  perform public.set_admin_work_deferral(staff_actor, f_status_close, v_until, 'Will close');
  update public.adoption_followup set status_id = closed_status where id = f_status_close;
  if not exists (
    select 1 from public.admin_work_deferral
    where actor_user_id = staff_actor and item_id = f_status_close
      and returned_reason = 'closed'
  ) then
    raise exception 'Status close did not release the reminder';
  end if;

  perform public.set_admin_work_deferral(staff_actor, f_complete, v_until, 'Will complete');
  update public.adoption_followup set completed_at = now() where id = f_complete;
  if not exists (
    select 1 from public.admin_work_deferral
    where actor_user_id = staff_actor and item_id = f_complete
      and returned_reason = 'completed'
  ) then
    raise exception 'Completion did not release the reminder';
  end if;

  perform public.set_admin_work_deferral(staff_actor, f_case_close, v_until, 'Case will close');
  update public.adoption_case set closed_at = now() where id = c_to_close;
  if not exists (
    select 1 from public.admin_work_deferral
    where actor_user_id = staff_actor and item_id = f_case_close
      and returned_reason = 'case_closed'
  ) then
    raise exception 'Case closure did not release the reminder';
  end if;

  perform public.set_admin_work_deferral(staff_actor, f_expired, v_until, 'Will expire');
  update public.admin_work_deferral
  set deferred_until = now() - interval '1 minute'
  where actor_user_id = staff_actor and item_id = f_expired;
  v_read := public.admin_personal_assigned_followups(staff_actor, 10);
  if exists (
    select 1 from jsonb_array_elements(v_read->'deferredItems') item
    where item->>'id' = f_expired::text
  ) or not exists (
    select 1 from jsonb_array_elements(v_read->'returnedItems') item
    where item->>'id' = f_expired::text and item->>'returnReason' = 'expired'
  ) then
    raise exception 'Expired reminder did not return: %', v_read;
  end if;

  perform public.set_admin_work_deferral(staff_actor, f_deleted, v_until, 'Will delete');
  delete from public.adoption_followup where id = f_deleted;
  if exists (select 1 from public.admin_work_deferral where item_id = f_deleted) then
    raise exception 'Deleted follow-up left an orphan reminder';
  end if;

  -- Active-role and grant fences.
  update auth.users set banned_until = now() + interval '1 day' where id = staff_actor;
  begin
    perform public.set_admin_work_deferral(staff_actor, f_low, v_until, 'Banned');
    raise exception 'Banned staff deferred a reminder';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_personal_assigned_followups(staff_actor, 3);
    raise exception 'Banned staff read the deferral list';
  exception when insufficient_privilege then null;
  end;

  if not (select relrowsecurity from pg_catalog.pg_class
          where oid = 'public.admin_work_deferral'::regclass) then
    raise exception 'admin_work_deferral does not have RLS';
  end if;
  if pg_catalog.has_function_privilege(
      'anon', 'public.set_admin_work_deferral(uuid,uuid,timestamptz,text)', 'execute'
    )
    or pg_catalog.has_function_privilege(
      'authenticated', 'public.set_admin_work_deferral(uuid,uuid,timestamptz,text)', 'execute'
    )
    or pg_catalog.has_function_privilege(
      'anon', 'public.admin_personal_assigned_followups(uuid,integer)', 'execute'
    )
    or pg_catalog.has_function_privilege(
      'authenticated', 'public.admin_personal_assigned_followups(uuid,integer)', 'execute'
    )
    or not pg_catalog.has_function_privilege(
      'service_role', 'public.set_admin_work_deferral(uuid,uuid,timestamptz,text)', 'execute'
    )
    or not pg_catalog.has_function_privilege(
      'service_role', 'public.admin_personal_assigned_followups(uuid,integer)', 'execute'
    )
    or pg_catalog.has_table_privilege('anon', 'public.admin_work_deferral', 'SELECT')
    or pg_catalog.has_table_privilege('authenticated', 'public.admin_work_deferral', 'SELECT')
    or not pg_catalog.has_table_privilege('service_role', 'public.admin_work_deferral', 'SELECT')
  then
    raise exception 'admin_work_deferral grants are wrong';
  end if;
end $$;

rollback;
