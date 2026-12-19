-- Sprint 8B: shared operation history and safe, audited undo for ownership/tag bulk actions.
create table public.admin_operation_reversal (
  operation_kind text not null check (
    operation_kind in ('crm_tag', 'crm_assignment', 'volunteer_review', 'adoption_assignment')
  ),
  operation_id uuid not null,
  actor_user_id uuid not null references auth.users(id),
  reverted_count integer not null check (reverted_count between 0 and 1000),
  created_at timestamptz not null default now(),
  primary key (operation_kind, operation_id)
);
alter table public.admin_operation_reversal enable row level security;
revoke all on public.admin_operation_reversal from public, anon, authenticated, service_role;
grant select, insert on public.admin_operation_reversal to service_role;

create function private.require_operation_center_actor(p_actor uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_role text;
begin
  select a.role into v_role
  from public.admin_user a
  join auth.users u on u.id = a.auth_user_id
  where a.auth_user_id = p_actor
    and a.status = 'active'
    and a.role in ('staff', 'treasurer', 'admin')
    and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until <= now())
  for share of a, u;
  if not found then
    raise exception 'Operation center actor unavailable' using errcode = '42501';
  end if;
  return v_role;
end $$;
revoke all on function private.require_operation_center_actor(uuid)
  from public, anon, authenticated, service_role;
grant execute on function private.require_operation_center_actor(uuid) to service_role;

create function public.list_admin_bulk_operations(p_actor uuid, p_limit integer default 30)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_role text;
  v_limit integer;
  v_entries jsonb := '[]'::jsonb;
begin
  v_role := private.require_operation_center_actor(p_actor);
  v_limit := greatest(1, least(coalesce(p_limit, 30), 100));

  if v_role in ('treasurer', 'admin') then
    v_entries := v_entries || coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', op.id, 'kind', 'crm_tag', 'createdAt', op.created_at,
        'expiresAt', op.expires_at, 'targetLabel', op.tag,
        'totalCount', c.total_count, 'pendingCount', c.pending_count,
        'succeededCount', c.succeeded_count, 'skippedCount', c.skipped_count,
        'conflictCount', c.conflict_count, 'failedCount', c.failed_count,
        'undoSupported', true, 'undoneAt', r.created_at,
        'revertedCount', coalesce(r.reverted_count, 0),
        'canRetry', c.pending_count > 0 and op.expires_at > now(),
        'canUndo', c.succeeded_count > 0 and r.created_at is null
      ) order by op.created_at desc)
      from (
        select * from public.crm_tag_bulk_operation
        where actor_user_id = p_actor
        order by created_at desc
        limit v_limit
      ) op
      cross join lateral (
        select count(*)::integer as total_count,
          count(*) filter (where i.status = 'pending')::integer as pending_count,
          count(*) filter (where i.status = 'succeeded')::integer as succeeded_count,
          count(*) filter (where i.status = 'skipped')::integer as skipped_count,
          count(*) filter (where i.status = 'conflict')::integer as conflict_count,
          count(*) filter (where i.status = 'failed')::integer as failed_count
        from public.crm_tag_bulk_item i where i.operation_id = op.id
      ) c
      left join public.admin_operation_reversal r
        on r.operation_kind = 'crm_tag' and r.operation_id = op.id
    ), '[]'::jsonb);

    v_entries := v_entries || coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', op.id, 'kind', 'crm_assignment', 'createdAt', op.created_at,
        'expiresAt', op.expires_at, 'targetLabel', assignee.email,
        'totalCount', c.total_count, 'pendingCount', c.pending_count,
        'succeededCount', c.succeeded_count, 'skippedCount', c.skipped_count,
        'conflictCount', c.conflict_count, 'failedCount', c.failed_count,
        'undoSupported', true, 'undoneAt', r.created_at,
        'revertedCount', coalesce(r.reverted_count, 0),
        'canRetry', c.pending_count > 0 and op.expires_at > now(),
        'canUndo', c.succeeded_count > 0 and r.created_at is null
      ) order by op.created_at desc)
      from (
        select * from public.crm_assignment_bulk_operation
        where actor_user_id = p_actor
        order by created_at desc
        limit v_limit
      ) op
      left join public.admin_user assignee on assignee.auth_user_id = op.assignee_user_id
      cross join lateral (
        select count(*)::integer as total_count,
          count(*) filter (where i.status = 'pending')::integer as pending_count,
          count(*) filter (where i.status = 'succeeded')::integer as succeeded_count,
          count(*) filter (where i.status = 'skipped')::integer as skipped_count,
          count(*) filter (where i.status = 'conflict')::integer as conflict_count,
          count(*) filter (where i.status = 'failed')::integer as failed_count
        from public.crm_assignment_bulk_item i where i.operation_id = op.id
      ) c
      left join public.admin_operation_reversal r
        on r.operation_kind = 'crm_assignment' and r.operation_id = op.id
    ), '[]'::jsonb);

    v_entries := v_entries || coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', op.id, 'kind', 'finance_bank_match', 'createdAt', op.created_at,
        'expiresAt', op.expires_at, 'targetLabel', null,
        'totalCount', c.total_count, 'pendingCount', c.pending_count,
        'succeededCount', c.succeeded_count, 'skippedCount', c.skipped_count,
        'conflictCount', c.conflict_count, 'failedCount', c.failed_count,
        'undoSupported', false, 'undoneAt', null, 'revertedCount', 0,
        'canRetry', false, 'canUndo', false
      ) order by op.created_at desc)
      from (
        select * from public.finance_bank_match_operation
        where actor_user_id = p_actor
        order by created_at desc
        limit v_limit
      ) op
      cross join lateral (
        select count(*)::integer as total_count,
          count(*) filter (where i.status = 'pending')::integer as pending_count,
          count(*) filter (where i.status = 'succeeded')::integer as succeeded_count,
          count(*) filter (where i.status = 'skipped')::integer as skipped_count,
          count(*) filter (where i.status = 'conflict')::integer as conflict_count,
          count(*) filter (where i.status = 'failed')::integer as failed_count
        from public.finance_bank_match_item i where i.operation_id = op.id
      ) c
    ), '[]'::jsonb);
  end if;

  if v_role in ('staff', 'admin') then
    v_entries := v_entries || coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', op.id, 'kind', 'sponsorship_followup', 'createdAt', op.created_at,
        'expiresAt', op.expires_at, 'targetLabel', assignee.email,
        'totalCount', c.total_count, 'pendingCount', c.pending_count,
        'succeededCount', c.succeeded_count, 'skippedCount', c.skipped_count,
        'conflictCount', c.conflict_count, 'failedCount', c.failed_count,
        'undoSupported', false, 'undoneAt', null, 'revertedCount', 0,
        'canRetry', c.pending_count > 0 and op.expires_at > now(),
        'canUndo', false
      ) order by op.created_at desc)
      from (
        select * from public.sponsorship_followup_bulk_operation
        where actor_user_id = p_actor
        order by created_at desc
        limit v_limit
      ) op
      left join public.admin_user assignee on assignee.auth_user_id = op.assignee_user_id
      cross join lateral (
        select count(*)::integer as total_count,
          count(*) filter (where i.status = 'pending')::integer as pending_count,
          count(*) filter (where i.status = 'succeeded')::integer as succeeded_count,
          count(*) filter (where i.status = 'skipped')::integer as skipped_count,
          count(*) filter (where i.status = 'conflict')::integer as conflict_count,
          count(*) filter (where i.status = 'failed')::integer as failed_count
        from public.sponsorship_followup_bulk_item i where i.operation_id = op.id
      ) c
    ), '[]'::jsonb);
  end if;

  if v_role = 'admin' then
    v_entries := v_entries || coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', op.id, 'kind', 'volunteer_review', 'createdAt', op.created_at,
        'expiresAt', op.expires_at, 'targetLabel', reviewer.email,
        'totalCount', c.total_count, 'pendingCount', c.pending_count,
        'succeededCount', c.succeeded_count, 'skippedCount', c.skipped_count,
        'conflictCount', c.conflict_count, 'failedCount', c.failed_count,
        'undoSupported', true, 'undoneAt', r.created_at,
        'revertedCount', coalesce(r.reverted_count, 0),
        'canRetry', c.pending_count > 0 and op.expires_at > now(),
        'canUndo', c.succeeded_count > 0 and r.created_at is null
      ) order by op.created_at desc)
      from (
        select * from public.volunteer_review_bulk_operation
        where actor_user_id = p_actor
        order by created_at desc
        limit v_limit
      ) op
      left join public.admin_user reviewer on reviewer.auth_user_id = op.reviewer_user_id
      cross join lateral (
        select count(*)::integer as total_count,
          count(*) filter (where i.status = 'pending')::integer as pending_count,
          count(*) filter (where i.status = 'succeeded')::integer as succeeded_count,
          count(*) filter (where i.status = 'skipped')::integer as skipped_count,
          count(*) filter (where i.status = 'conflict')::integer as conflict_count,
          count(*) filter (where i.status = 'failed')::integer as failed_count
        from public.volunteer_review_bulk_item i where i.operation_id = op.id
      ) c
      left join public.admin_operation_reversal r
        on r.operation_kind = 'volunteer_review' and r.operation_id = op.id
    ), '[]'::jsonb);

    v_entries := v_entries || coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', op.id, 'kind', 'adoption_assignment', 'createdAt', op.created_at,
        'expiresAt', op.expires_at, 'targetLabel', assignee.email,
        'totalCount', c.total_count, 'pendingCount', c.pending_count,
        'succeededCount', c.succeeded_count, 'skippedCount', c.skipped_count,
        'conflictCount', c.conflict_count, 'failedCount', c.failed_count,
        'undoSupported', true, 'undoneAt', r.created_at,
        'revertedCount', coalesce(r.reverted_count, 0),
        'canRetry', c.pending_count > 0 and op.expires_at > now(),
        'canUndo', c.succeeded_count > 0 and r.created_at is null
      ) order by op.created_at desc)
      from (
        select * from public.adoption_assignment_bulk_operation
        where actor_user_id = p_actor
        order by created_at desc
        limit v_limit
      ) op
      left join public.admin_user assignee on assignee.auth_user_id = op.assignee_user_id
      cross join lateral (
        select count(*)::integer as total_count,
          count(*) filter (where i.status = 'pending')::integer as pending_count,
          count(*) filter (where i.status = 'succeeded')::integer as succeeded_count,
          count(*) filter (where i.status = 'skipped')::integer as skipped_count,
          count(*) filter (where i.status = 'conflict')::integer as conflict_count,
          count(*) filter (where i.status = 'failed')::integer as failed_count
        from public.adoption_assignment_bulk_item i where i.operation_id = op.id
      ) c
      left join public.admin_operation_reversal r
        on r.operation_kind = 'adoption_assignment' and r.operation_id = op.id
    ), '[]'::jsonb);

    v_entries := v_entries || coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', op.id, 'kind', 'animal_review', 'createdAt', op.created_at,
        'expiresAt', op.expires_at, 'targetLabel', null,
        'totalCount', c.total_count, 'pendingCount', c.pending_count,
        'succeededCount', c.succeeded_count, 'skippedCount', c.skipped_count,
        'conflictCount', c.conflict_count, 'failedCount', c.failed_count,
        'undoSupported', false, 'undoneAt', null, 'revertedCount', 0,
        'canRetry', c.pending_count > 0 and op.expires_at > now(),
        'canUndo', false
      ) order by op.created_at desc)
      from (
        select * from public.animal_review_bulk_operation
        where actor_user_id = p_actor
        order by created_at desc
        limit v_limit
      ) op
      cross join lateral (
        select count(*)::integer as total_count,
          count(*) filter (where i.status = 'pending')::integer as pending_count,
          count(*) filter (where i.status = 'succeeded')::integer as succeeded_count,
          count(*) filter (where i.status = 'skipped')::integer as skipped_count,
          count(*) filter (where i.status = 'conflict')::integer as conflict_count,
          count(*) filter (where i.status = 'failed')::integer as failed_count
        from public.animal_review_bulk_item i where i.operation_id = op.id
      ) c
    ), '[]'::jsonb);

    v_entries := v_entries || coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', op.id, 'kind', 'cms_review', 'createdAt', op.created_at,
        'expiresAt', op.expires_at, 'targetLabel', null,
        'totalCount', c.total_count, 'pendingCount', c.pending_count,
        'succeededCount', c.succeeded_count, 'skippedCount', c.skipped_count,
        'conflictCount', c.conflict_count, 'failedCount', c.failed_count,
        'undoSupported', false, 'undoneAt', null, 'revertedCount', 0,
        'canRetry', c.pending_count > 0 and op.expires_at > now(),
        'canUndo', false
      ) order by op.created_at desc)
      from (
        select * from public.cms_review_bulk_operation
        where actor_user_id = p_actor
        order by created_at desc
        limit v_limit
      ) op
      cross join lateral (
        select count(*)::integer as total_count,
          count(*) filter (where i.status = 'pending')::integer as pending_count,
          count(*) filter (where i.status = 'succeeded')::integer as succeeded_count,
          count(*) filter (where i.status = 'skipped')::integer as skipped_count,
          count(*) filter (where i.status = 'conflict')::integer as conflict_count,
          count(*) filter (where i.status = 'failed')::integer as failed_count
        from public.cms_review_bulk_item i where i.operation_id = op.id
      ) c
    ), '[]'::jsonb);
  end if;

  return coalesce((
    select jsonb_agg(x.entry order by x.created_at desc)
    from (
      select e.entry, (e.entry ->> 'createdAt')::timestamptz as created_at
      from jsonb_array_elements(v_entries) as e(entry)
      order by (e.entry ->> 'createdAt')::timestamptz desc
      limit v_limit
    ) x
  ), '[]'::jsonb);
end $$;
revoke all on function public.list_admin_bulk_operations(uuid, integer)
  from public, anon, authenticated;
grant execute on function public.list_admin_bulk_operations(uuid, integer) to service_role;

create function public.undo_crm_tag_bulk_operation(p_actor uuid, p_operation uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_op public.crm_tag_bulk_operation%rowtype;
  v_item public.crm_tag_bulk_item%rowtype;
  v_supporter public.supporter%rowtype;
  v_reversal public.admin_operation_reversal%rowtype;
  v_reverted integer := 0;
  v_pending integer := 0;
begin
  perform private.require_crm_tag_bulk_actor(p_actor);
  select * into v_op from public.crm_tag_bulk_operation
  where id = p_operation and actor_user_id = p_actor for update;
  if not found then
    raise exception 'Bulk operation unavailable' using errcode = '42501';
  end if;
  select * into v_reversal from public.admin_operation_reversal
  where operation_kind = 'crm_tag' and operation_id = p_operation;
  if found then
    return jsonb_build_object(
      'kind', 'crm_tag', 'operationId', p_operation,
      'revertedCount', v_reversal.reverted_count,
      'undoneAt', v_reversal.created_at, 'replayed', true
    );
  end if;
  if not exists (
    select 1 from public.crm_tag_bulk_item
    where operation_id = p_operation and status = 'succeeded'
  ) then
    raise exception 'No applied changes to undo' using errcode = 'P0001';
  end if;
  for v_item in
    select * from public.crm_tag_bulk_item
    where operation_id = p_operation and status = 'succeeded'
    order by ordinal
  loop
    select * into v_supporter from public.supporter
    where id = v_item.supporter_id for update;
    if not found
      or v_supporter.deleted_at is not null
      or v_supporter.edit_version is distinct from v_item.expected_version + 1
      or v_supporter.tags is distinct from v_item.after_tags
    then
      raise exception 'Operation undo conflict' using errcode = '40001';
    end if;
    update public.supporter set tags = v_item.before_tags where id = v_supporter.id;
    insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
    values(
      p_actor, 'supporter.bulk_tag_revert', 'supporter', v_supporter.id::text,
      jsonb_build_object(
        'operationId', p_operation, 'tag', v_op.tag,
        'beforeTags', v_item.after_tags, 'afterTags', v_item.before_tags
      )
    );
    v_reverted := v_reverted + 1;
  end loop;
  update public.crm_tag_bulk_item
  set status = 'skipped', reason_code = 'operation_undone', applied_at = clock_timestamp()
  where operation_id = p_operation and status = 'pending';
  get diagnostics v_pending = row_count;
  insert into public.admin_operation_reversal(
    operation_kind, operation_id, actor_user_id, reverted_count
  ) values('crm_tag', p_operation, p_actor, v_reverted)
  returning * into v_reversal;
  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  values(
    p_actor, 'crm_tag_bulk.undo', 'crm_tag_bulk_operation', p_operation::text,
    jsonb_build_object(
      'revertedCount', v_reverted, 'pendingDiscarded', v_pending, 'tag', v_op.tag
    )
  );
  return jsonb_build_object(
    'kind', 'crm_tag', 'operationId', p_operation,
    'revertedCount', v_reverted, 'undoneAt', v_reversal.created_at, 'replayed', false
  );
end $$;
revoke all on function public.undo_crm_tag_bulk_operation(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.undo_crm_tag_bulk_operation(uuid, uuid) to service_role;

create function public.undo_crm_assignment_bulk_operation(p_actor uuid, p_operation uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_op public.crm_assignment_bulk_operation%rowtype;
  v_item public.crm_assignment_bulk_item%rowtype;
  v_reversal public.admin_operation_reversal%rowtype;
  v_reverted integer := 0;
  v_pending integer := 0;
begin
  perform private.require_crm_assignment_user(p_actor);
  select * into v_op from public.crm_assignment_bulk_operation
  where id = p_operation and actor_user_id = p_actor for update;
  if not found then
    raise exception 'Bulk operation unavailable' using errcode = '42501';
  end if;
  select * into v_reversal from public.admin_operation_reversal
  where operation_kind = 'crm_assignment' and operation_id = p_operation;
  if found then
    return jsonb_build_object(
      'kind', 'crm_assignment', 'operationId', p_operation,
      'revertedCount', v_reversal.reverted_count,
      'undoneAt', v_reversal.created_at, 'replayed', true
    );
  end if;
  if not exists (
    select 1 from public.crm_assignment_bulk_item
    where operation_id = p_operation and status = 'succeeded'
  ) then
    raise exception 'No applied changes to undo' using errcode = 'P0001';
  end if;
  for v_item in
    select * from public.crm_assignment_bulk_item
    where operation_id = p_operation and status = 'succeeded'
    order by ordinal
  loop
    if v_item.before_assignee is not null then
      perform 1 from public.admin_user a
      join auth.users u on u.id = a.auth_user_id
      where a.auth_user_id = v_item.before_assignee
        and a.status = 'active'
        and a.role in ('treasurer', 'admin')
        and u.email_confirmed_at is not null
        and (u.banned_until is null or u.banned_until <= now())
      for share of a, u;
      if not found then
        raise exception 'Operation undo conflict' using errcode = '40001';
      end if;
    end if;
    perform 1 from public.supporter s
    where s.id = v_item.supporter_id
      and s.deleted_at is null
      and s.edit_version = v_item.expected_version + 1
      and s.crm_assignee_user_id is not distinct from v_item.after_assignee
    for update;
    if not found then
      raise exception 'Operation undo conflict' using errcode = '40001';
    end if;
    update public.supporter
    set crm_assignee_user_id = v_item.before_assignee
    where id = v_item.supporter_id;
    insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
    values(
      p_actor, 'supporter.bulk_revert_crm_followup', 'supporter', v_item.supporter_id::text,
      jsonb_build_object(
        'operationId', p_operation,
        'beforeAssigneeUserId', v_item.after_assignee,
        'afterAssigneeUserId', v_item.before_assignee
      )
    );
    v_reverted := v_reverted + 1;
  end loop;
  update public.crm_assignment_bulk_item
  set status = 'skipped', reason_code = 'operation_undone', applied_at = clock_timestamp()
  where operation_id = p_operation and status = 'pending';
  get diagnostics v_pending = row_count;
  insert into public.admin_operation_reversal(
    operation_kind, operation_id, actor_user_id, reverted_count
  ) values('crm_assignment', p_operation, p_actor, v_reverted)
  returning * into v_reversal;
  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  values(
    p_actor, 'crm_assignment_bulk.undo', 'crm_assignment_bulk_operation', p_operation::text,
    jsonb_build_object(
      'revertedCount', v_reverted, 'pendingDiscarded', v_pending,
      'assigneeUserId', v_op.assignee_user_id
    )
  );
  return jsonb_build_object(
    'kind', 'crm_assignment', 'operationId', p_operation,
    'revertedCount', v_reverted, 'undoneAt', v_reversal.created_at, 'replayed', false
  );
end $$;
revoke all on function public.undo_crm_assignment_bulk_operation(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.undo_crm_assignment_bulk_operation(uuid, uuid) to service_role;

create function public.undo_volunteer_review_bulk_operation(p_actor uuid, p_operation uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_op public.volunteer_review_bulk_operation%rowtype;
  v_item public.volunteer_review_bulk_item%rowtype;
  v_profile public.volunteer_profile%rowtype;
  v_assignment public.volunteer_profile_review_assignment%rowtype;
  v_reversal public.admin_operation_reversal%rowtype;
  v_reverted integer := 0;
  v_pending integer := 0;
  v_written integer := 0;
begin
  perform private.require_volunteer_review_bulk_actor(p_actor);
  select * into v_op from public.volunteer_review_bulk_operation
  where id = p_operation and actor_user_id = p_actor for update;
  if not found then
    raise exception 'Volunteer review operation unavailable' using errcode = '42501';
  end if;
  select * into v_reversal from public.admin_operation_reversal
  where operation_kind = 'volunteer_review' and operation_id = p_operation;
  if found then
    return jsonb_build_object(
      'kind', 'volunteer_review', 'operationId', p_operation,
      'revertedCount', v_reversal.reverted_count,
      'undoneAt', v_reversal.created_at, 'replayed', true
    );
  end if;
  if not exists (
    select 1 from public.volunteer_review_bulk_item
    where operation_id = p_operation and status = 'succeeded'
  ) then
    raise exception 'No applied changes to undo' using errcode = 'P0001';
  end if;
  for v_item in
    select * from public.volunteer_review_bulk_item
    where operation_id = p_operation and status = 'succeeded'
    order by ordinal
  loop
    if v_item.before_reviewer is not null then
      perform 1 from public.admin_user a
      join auth.users u on u.id = a.auth_user_id
      where a.auth_user_id = v_item.before_reviewer
        and a.status = 'active'
        and a.role in ('staff', 'admin')
        and u.email_confirmed_at is not null
        and (u.banned_until is null or u.banned_until <= now())
      for share of a, u;
      if not found then
        raise exception 'Operation undo conflict' using errcode = '40001';
      end if;
    end if;
    select * into v_profile from public.volunteer_profile
    where id = v_item.profile_id for update;
    select * into v_assignment from public.volunteer_profile_review_assignment
    where profile_id = v_item.profile_id for update;
    if v_profile.id is null
      or v_profile.status = 'suspended'
      or v_profile.revision is distinct from v_item.expected_profile_revision
      or v_assignment.version is distinct from v_item.expected_assignment_version + 1
      or v_assignment.reviewer_user_id is distinct from v_item.after_reviewer
    then
      raise exception 'Operation undo conflict' using errcode = '40001';
    end if;
    if v_item.before_reviewer is null then
      delete from public.volunteer_profile_review_assignment
      where profile_id = v_item.profile_id
        and version = v_item.expected_assignment_version + 1
        and reviewer_user_id = v_item.after_reviewer;
      get diagnostics v_written = row_count;
      if v_written <> 1 then
        raise exception 'Operation undo conflict' using errcode = '40001';
      end if;
    else
      update public.volunteer_profile_review_assignment
      set reviewer_user_id = v_item.before_reviewer,
          version = version + 1,
          updated_by = p_actor,
          updated_at = clock_timestamp()
      where profile_id = v_item.profile_id
        and version = v_item.expected_assignment_version + 1
        and reviewer_user_id = v_item.after_reviewer;
      get diagnostics v_written = row_count;
      if v_written <> 1 then
        raise exception 'Operation undo conflict' using errcode = '40001';
      end if;
    end if;
    insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
    values(
      p_actor, 'volunteer_profile.bulk_revert_reviewer', 'volunteer_profile',
      v_item.profile_id::text,
      jsonb_build_object(
        'operationId', p_operation,
        'beforeReviewer', v_item.after_reviewer,
        'afterReviewer', v_item.before_reviewer,
        'profileRevision', v_item.expected_profile_revision
      )
    );
    v_reverted := v_reverted + 1;
  end loop;
  update public.volunteer_review_bulk_item
  set status = 'skipped', reason_code = 'operation_undone', applied_at = clock_timestamp()
  where operation_id = p_operation and status = 'pending';
  get diagnostics v_pending = row_count;
  insert into public.admin_operation_reversal(
    operation_kind, operation_id, actor_user_id, reverted_count
  ) values('volunteer_review', p_operation, p_actor, v_reverted)
  returning * into v_reversal;
  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  values(
    p_actor, 'volunteer_review_bulk.undo', 'volunteer_review_bulk_operation',
    p_operation::text,
    jsonb_build_object(
      'revertedCount', v_reverted, 'pendingDiscarded', v_pending,
      'reviewerUserId', v_op.reviewer_user_id
    )
  );
  return jsonb_build_object(
    'kind', 'volunteer_review', 'operationId', p_operation,
    'revertedCount', v_reverted, 'undoneAt', v_reversal.created_at, 'replayed', false
  );
end $$;
revoke all on function public.undo_volunteer_review_bulk_operation(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.undo_volunteer_review_bulk_operation(uuid, uuid)
  to service_role;

create function public.undo_adoption_assignment_bulk_operation(p_actor uuid, p_operation uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_op public.adoption_assignment_bulk_operation%rowtype;
  v_item public.adoption_assignment_bulk_item%rowtype;
  v_case public.adoption_case%rowtype;
  v_reversal public.admin_operation_reversal%rowtype;
  v_reverted integer := 0;
  v_pending integer := 0;
begin
  perform private.require_adoption_assignment_bulk_actor(p_actor);
  select * into v_op from public.adoption_assignment_bulk_operation
  where id = p_operation and actor_user_id = p_actor for update;
  if not found then
    raise exception 'Adoption assignment operation unavailable' using errcode = '42501';
  end if;
  select * into v_reversal from public.admin_operation_reversal
  where operation_kind = 'adoption_assignment' and operation_id = p_operation;
  if found then
    return jsonb_build_object(
      'kind', 'adoption_assignment', 'operationId', p_operation,
      'revertedCount', v_reversal.reverted_count,
      'undoneAt', v_reversal.created_at, 'replayed', true
    );
  end if;
  if not exists (
    select 1 from public.adoption_assignment_bulk_item
    where operation_id = p_operation and status = 'succeeded'
  ) then
    raise exception 'No applied changes to undo' using errcode = 'P0001';
  end if;
  for v_item in
    select * from public.adoption_assignment_bulk_item
    where operation_id = p_operation and status = 'succeeded'
    order by ordinal
  loop
    if v_item.before_assignee is not null then
      perform 1 from public.admin_user a
      join auth.users u on u.id = a.auth_user_id
      where a.auth_user_id = v_item.before_assignee
        and a.status = 'active'
        and a.role in ('staff', 'admin')
        and u.email_confirmed_at is not null
        and (u.banned_until is null or u.banned_until <= now())
      for share of a, u;
      if not found then
        raise exception 'Operation undo conflict' using errcode = '40001';
      end if;
    end if;
    select * into v_case from public.adoption_case
    where id = v_item.case_id for update;
    if v_case.id is null
      or v_case.closed_at is not null
      or v_case.processed
      or v_case.bulk_row_version is distinct from v_item.expected_row_version + 1
      or v_case.assigned_to is distinct from v_item.after_assignee
    then
      raise exception 'Operation undo conflict' using errcode = '40001';
    end if;
    update public.adoption_case
    set assigned_to = v_item.before_assignee, updated_at = clock_timestamp()
    where id = v_item.case_id;
    insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
    values(
      p_actor, 'adoption_case.bulk_revert_owner', 'adoption_case', v_item.case_id::text,
      jsonb_build_object(
        'operationId', p_operation,
        'beforeAssignee', v_item.after_assignee,
        'afterAssignee', v_item.before_assignee,
        'expectedRowVersion', v_item.expected_row_version
      )
    );
    v_reverted := v_reverted + 1;
  end loop;
  update public.adoption_assignment_bulk_item
  set status = 'skipped', reason_code = 'operation_undone', applied_at = clock_timestamp()
  where operation_id = p_operation and status = 'pending';
  get diagnostics v_pending = row_count;
  insert into public.admin_operation_reversal(
    operation_kind, operation_id, actor_user_id, reverted_count
  ) values('adoption_assignment', p_operation, p_actor, v_reverted)
  returning * into v_reversal;
  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  values(
    p_actor, 'adoption_assignment_bulk.undo', 'adoption_assignment_bulk_operation',
    p_operation::text,
    jsonb_build_object(
      'revertedCount', v_reverted, 'pendingDiscarded', v_pending,
      'assigneeUserId', v_op.assignee_user_id
    )
  );
  return jsonb_build_object(
    'kind', 'adoption_assignment', 'operationId', p_operation,
    'revertedCount', v_reverted, 'undoneAt', v_reversal.created_at, 'replayed', false
  );
end $$;
revoke all on function public.undo_adoption_assignment_bulk_operation(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.undo_adoption_assignment_bulk_operation(uuid, uuid)
  to service_role;
