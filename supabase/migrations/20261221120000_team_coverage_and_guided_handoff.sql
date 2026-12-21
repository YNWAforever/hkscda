-- Sprint 14A/14B: role-scoped team coverage read model and guided ownership handoff.
-- Coverage returns counts and owner account state only. Handoff previews delegate to the
-- existing audited assignment preview/apply RPCs and only add source-ownership matching:
-- any pending item whose owner no longer matches the requested source is skipped before
-- the operator can apply it. No status, payment, volunteer or public record is changed.

create index if not exists sponsorship_pledge_followup_assignee_idx
  on public.sponsorship_pledge (followup_assignee_user_id, created_at)
  where status = 'needs_followup';

create or replace function public.admin_team_coverage(p_actor uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  actor public.admin_user%rowtype;
  v_domains jsonb := '[]'::jsonb;
  v_domain jsonb;
begin
  select * into actor from public.admin_user
  where auth_user_id = p_actor and status = 'active';
  if not found then
    raise exception 'Active admin actor required' using errcode = '42501';
  end if;

  if actor.role in ('admin', 'staff') then
    with accounts as (
      select a.auth_user_id, a.email, a.role, a.status,
        (a.status = 'active' and u.id is not null and u.email_confirmed_at is not null
          and (u.banned_until is null or u.banned_until <= now())) as is_active
      from public.admin_user a
      left join auth.users u on u.id = a.auth_user_id
    ),
    open_cases as (
      select c.id, c.assigned_to, c.created_at,
        exists (
          select 1 from public.adoption_followup f
          where f.adoption_case_id = c.id and f.completed_at is null
            and f.due_at is not null and f.due_at < now()
        ) as has_overdue
      from public.adoption_case c
      where c.closed_at is null
    ),
    owner_rows as (
      select o.assigned_to as owner_id,
        coalesce(ac.email, '') as email,
        coalesce(ac.role, '') as role,
        case
          when ac.auth_user_id is null then 'removed'
          when ac.is_active then 'active'
          when ac.status = 'pending' then 'pending'
          else 'disabled'
        end as account_state,
        count(*)::integer as open_count,
        (count(*) filter (where o.has_overdue))::integer as overdue_count,
        min(o.created_at) as oldest_at
      from open_cases o
      left join accounts ac on ac.auth_user_id = o.assigned_to
      where o.assigned_to is not null
      group by o.assigned_to, ac.email, ac.role, ac.status, ac.auth_user_id, ac.is_active
    )
    select jsonb_build_object(
      'domain', 'adoption',
      'handoffAllowed', actor.role = 'admin',
      'totalOpenCount', (select count(*)::integer from open_cases),
      'unassignedCount', (select count(*)::integer from open_cases where assigned_to is null),
      'overdueCount', (select count(*)::integer from open_cases where has_overdue),
      'inactiveAssignedCount', coalesce(
        (select sum(open_count)::integer from owner_rows where account_state <> 'active'), 0
      ),
      'oldestOpenAt', (select min(created_at) from open_cases),
      'oldestUnassignedAt', (
        select min(created_at) from open_cases where assigned_to is null
      ),
      'oldestOverdueDueAt', (
        select min(f.due_at)
        from public.adoption_followup f
        join public.adoption_case c on c.id = f.adoption_case_id
        where c.closed_at is null and f.completed_at is null and f.due_at < now()
      ),
      'oldestInactiveAt', (
        select min(oldest_at) from owner_rows where account_state <> 'active'
      ),
      'owners', coalesce((
        select jsonb_agg(jsonb_build_object(
          'ownerId', owner_id,
          'email', email,
          'role', role,
          'accountState', account_state,
          'count', open_count,
          'overdueCount', overdue_count,
          'oldestAt', oldest_at
        ) order by (account_state <> 'active') desc, overdue_count desc, open_count desc, email, owner_id)
        from owner_rows
      ), '[]'::jsonb)
    ) into v_domain;
    v_domains := v_domains || jsonb_build_array(v_domain);
  end if;

  if actor.role in ('admin', 'treasurer') then
    with accounts as (
      select a.auth_user_id, a.email, a.role, a.status,
        (a.status = 'active' and u.id is not null and u.email_confirmed_at is not null
          and (u.banned_until is null or u.banned_until <= now())) as is_active
      from public.admin_user a
      left join auth.users u on u.id = a.auth_user_id
    ),
    active_supporters as (
      select s.id, s.crm_assignee_user_id, s.created_at
      from public.supporter s
      where s.deleted_at is null
    ),
    owner_rows as (
      select o.crm_assignee_user_id as owner_id,
        coalesce(ac.email, '') as email,
        coalesce(ac.role, '') as role,
        case
          when ac.auth_user_id is null then 'removed'
          when ac.is_active then 'active'
          when ac.status = 'pending' then 'pending'
          else 'disabled'
        end as account_state,
        count(*)::integer as open_count,
        min(o.created_at) as oldest_at
      from active_supporters o
      left join accounts ac on ac.auth_user_id = o.crm_assignee_user_id
      where o.crm_assignee_user_id is not null
      group by o.crm_assignee_user_id, ac.email, ac.role, ac.status, ac.auth_user_id, ac.is_active
    )
    select jsonb_build_object(
      'domain', 'supporter',
      'handoffAllowed', actor.role in ('admin', 'treasurer'),
      'totalCount', (select count(*)::integer from active_supporters),
      'unassignedCount', (
        select count(*)::integer from active_supporters where crm_assignee_user_id is null
      ),
      'inactiveAssignedCount', coalesce(
        (select sum(open_count)::integer from owner_rows where account_state <> 'active'), 0
      ),
      'oldestUnassignedAt', (
        select min(created_at) from active_supporters where crm_assignee_user_id is null
      ),
      'oldestInactiveAt', (
        select min(oldest_at) from owner_rows where account_state <> 'active'
      ),
      'owners', coalesce((
        select jsonb_agg(jsonb_build_object(
          'ownerId', owner_id,
          'email', email,
          'role', role,
          'accountState', account_state,
          'count', open_count,
          'overdueCount', null,
          'oldestAt', oldest_at
        ) order by (account_state <> 'active') desc, open_count desc, email, owner_id)
        from owner_rows
      ), '[]'::jsonb)
    ) into v_domain;
    v_domains := v_domains || jsonb_build_array(v_domain);
  end if;

  if actor.role in ('admin', 'staff', 'treasurer') then
    with accounts as (
      select a.auth_user_id, a.email, a.role, a.status,
        (a.status = 'active' and u.id is not null and u.email_confirmed_at is not null
          and (u.banned_until is null or u.banned_until <= now())) as is_active
      from public.admin_user a
      left join auth.users u on u.id = a.auth_user_id
    ),
    needs_followup as (
      select p.id, p.followup_assignee_user_id, p.created_at
      from public.sponsorship_pledge p
      where p.status = 'needs_followup'
    ),
    owner_rows as (
      select o.followup_assignee_user_id as owner_id,
        coalesce(ac.email, '') as email,
        coalesce(ac.role, '') as role,
        case
          when ac.auth_user_id is null then 'removed'
          when ac.is_active then 'active'
          when ac.status = 'pending' then 'pending'
          else 'disabled'
        end as account_state,
        count(*)::integer as open_count,
        min(o.created_at) as oldest_at
      from needs_followup o
      left join accounts ac on ac.auth_user_id = o.followup_assignee_user_id
      where o.followup_assignee_user_id is not null
      group by o.followup_assignee_user_id, ac.email, ac.role, ac.status, ac.auth_user_id,
        ac.is_active
    )
    select jsonb_build_object(
      'domain', 'sponsorship',
      'handoffAllowed', actor.role in ('admin', 'staff'),
      'totalOpenCount', (select count(*)::integer from needs_followup),
      'unassignedCount', (
        select count(*)::integer from needs_followup where followup_assignee_user_id is null
      ),
      'inactiveAssignedCount', coalesce(
        (select sum(open_count)::integer from owner_rows where account_state <> 'active'), 0
      ),
      'oldestOpenAt', (select min(created_at) from needs_followup),
      'oldestUnassignedAt', (
        select min(created_at) from needs_followup where followup_assignee_user_id is null
      ),
      'oldestInactiveAt', (
        select min(oldest_at) from owner_rows where account_state <> 'active'
      ),
      'owners', coalesce((
        select jsonb_agg(jsonb_build_object(
          'ownerId', owner_id,
          'email', email,
          'role', role,
          'accountState', account_state,
          'count', open_count,
          'overdueCount', null,
          'oldestAt', oldest_at
        ) order by (account_state <> 'active') desc, open_count desc, email, owner_id)
        from owner_rows
      ), '[]'::jsonb)
    ) into v_domain;
    v_domains := v_domains || jsonb_build_array(v_domain);
  end if;

  return jsonb_build_object('generatedAt', now(), 'domains', v_domains);
end;
$function$;

revoke all on function public.admin_team_coverage(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_team_coverage(uuid) to service_role;

-- Allowlisted owner filter for the CRM supporter queue and exports.
create or replace function private.crm_matching_supporters(p_filters jsonb)
returns setof public.supporter language sql stable set search_path = public, pg_temp as $$
 select s.* from public.supporter s
 where (coalesce((p_filters->>'includeDeleted')::boolean,false) or s.deleted_at is null)
 and (p_filters->>'tag' is null or s.tags @> array[p_filters->>'tag'])
 and (p_filters->>'role' is null or exists(select 1 from public.supporter_role r where r.supporter_id=s.id and r.role=p_filters->>'role'))
 and (nullif(p_filters->>'owner','') is null
   or (p_filters->>'owner' = 'unassigned' and s.crm_assignee_user_id is null)
   or (p_filters->>'owner' = 'user' and s.crm_assignee_user_id::text = p_filters->>'ownerUser'))
 and (p_filters->>'purpose' is null or exists(
   select 1 from public.donation d where d.supporter_id=s.id and d.purpose=p_filters->>'purpose'))
 and (p_filters->>'receiptNeeded' is null or exists(
   select 1 from public.donation d where d.supporter_id=s.id
   and d.status='succeeded' and d.receipt_requested and d.amount_cents-d.refunded_cents>=1
   and not exists(select 1 from public.receipt r where r.status='issued' and r.donation_ids @> array[d.id])
 )=(p_filters->>'receiptNeeded')::boolean)
 and ((p_filters->>'consentChannel' is null and p_filters->>'consentStatus' is null) or exists(
   select 1 from (select distinct on (c.channel) c.channel,c.status from public.consent c where c.supporter_id=s.id
     order by c.channel,c.timestamp desc,(c.status='opt_out') desc,c.id desc) latest
   where (p_filters->>'consentChannel' is null or latest.channel=p_filters->>'consentChannel')
   and (p_filters->>'consentStatus' is null or latest.status=p_filters->>'consentStatus')))
 and (nullif(trim(p_filters->>'q'),'') is null
   or lower(s.email::text)=lower(trim(p_filters->>'q'))
   or strpos(lower(s.name),lower(trim(p_filters->>'q')))>0
   or strpos(lower(coalesce(s.phone,'')),lower(trim(p_filters->>'q')))>0
   or exists(select 1 from public.donation d where d.supporter_id=s.id and
      (d.id::text=lower(trim(p_filters->>'q')) or d.purpose=trim(p_filters->>'q') or exists(
        select 1 from public.payment p where p.donation_id=d.id and
        (strpos(lower(coalesce(p.provider_ref,'')),lower(trim(p_filters->>'q')))>0 or strpos(lower(coalesce(p.bank_reference,'')),lower(trim(p_filters->>'q')))>0))))
   or exists(select 1 from public.receipt r where r.supporter_id=s.id and strpos(lower(r.receipt_no),lower(trim(p_filters->>'q')))>0));
$$;
revoke all on function private.crm_matching_supporters(jsonb) from public, anon, authenticated;

create or replace function public.create_adoption_assignment_handoff_preview(
  p_actor uuid,
  p_source_owners uuid[],
  p_include_unassigned boolean,
  p_assignee uuid,
  p_status uuid,
  p_min_age_days integer,
  p_filter_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owners uuid[];
  v_ids uuid[];
  v_operation uuid;
  v_changed integer := 0;
  v_include boolean := coalesce(p_include_unassigned, false);
begin
  perform private.require_adoption_assignment_bulk_actor(p_actor);
  perform private.require_adoption_assignment_bulk_assignee(p_assignee);
  if p_status is null or p_min_age_days is null or p_min_age_days < 0 or p_min_age_days > 3650
    or coalesce(p_filter_hash, '') !~ '^[0-9a-f]{64}$'
    or not exists (
      select 1 from public.coordinator_status s
      where s.id = p_status and s.category = 'adoption_case'
        and s.is_active and not s.is_closing and not s.is_final
    ) then
    raise exception 'Invalid adoption assignment preview' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct owner_id), '{}'::uuid[]) into v_owners
  from unnest(coalesce(p_source_owners, '{}'::uuid[])) owner_id
  where owner_id is not null;
  if cardinality(v_owners) < 1 and not v_include then
    raise exception 'Invalid adoption assignment preview' using errcode = '22023';
  end if;
  select coalesce(array_agg(candidate.id order by candidate.created_at, candidate.id), '{}'::uuid[])
  into v_ids
  from (
    select c.id, c.created_at
    from public.adoption_case c
    where c.closed_at is null and c.status_id = p_status
      and (
        (c.assigned_to is null and v_include)
        or (c.assigned_to is not null and c.assigned_to = any(v_owners))
      )
    order by c.created_at, c.id
    limit 1000
  ) candidate;
  if cardinality(v_ids) = 0 then
    raise exception 'No records match this handoff source' using errcode = 'P0002';
  end if;
  v_operation := (
    public.create_adoption_assignment_bulk_preview(
      p_actor, v_ids, p_assignee, p_status, p_min_age_days, p_filter_hash
    ) ->> 'operationId'
  )::uuid;
  with changed as (
    update public.adoption_assignment_bulk_item i
    set status = 'skipped', reason_code = 'source_changed'
    where i.operation_id = v_operation
      and i.status = 'pending'
      and (
        (i.before_assignee is null and not v_include)
        or (i.before_assignee is not null and not (i.before_assignee = any(v_owners)))
      )
    returning i.case_id
  )
  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  select p_actor, 'adoption_assignment_bulk.item_result', 'adoption_assignment_bulk_item',
    changed.case_id::text,
    jsonb_build_object(
      'operationId', v_operation,
      'status', 'skipped',
      'reasonCode', 'source_changed'
    )
  from changed;
  get diagnostics v_changed = row_count;
  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  values (
    p_actor,
    'admin_handoff.preview',
    'adoption_assignment_bulk_operation',
    v_operation::text,
    jsonb_build_object(
      'domain', 'adoption',
      'sourceOwners', to_jsonb(v_owners),
      'includeUnassigned', v_include,
      'assigneeUserId', p_assignee,
      'selectionCount', cardinality(v_ids),
      'sourceChangedCount', v_changed
    )
  );
  return public.get_adoption_assignment_bulk_operation(p_actor, v_operation);
end;
$function$;

revoke all on function public.create_adoption_assignment_handoff_preview(
  uuid,uuid[],boolean,uuid,uuid,integer,text
) from public, anon, authenticated, service_role;
grant execute on function public.create_adoption_assignment_handoff_preview(
  uuid,uuid[],boolean,uuid,uuid,integer,text
) to service_role;

create or replace function public.create_crm_assignment_handoff_preview(
  p_actor uuid,
  p_source_owners uuid[],
  p_include_unassigned boolean,
  p_assignee uuid,
  p_filter_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owners uuid[];
  v_ids uuid[];
  v_operation uuid;
  v_changed integer := 0;
  v_include boolean := coalesce(p_include_unassigned, false);
begin
  perform private.require_crm_assignment_user(p_actor);
  perform private.require_crm_assignment_user(p_assignee);
  if coalesce(p_filter_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid CRM assignment preview' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct owner_id), '{}'::uuid[]) into v_owners
  from unnest(coalesce(p_source_owners, '{}'::uuid[])) owner_id
  where owner_id is not null;
  if cardinality(v_owners) < 1 and not v_include then
    raise exception 'Invalid CRM assignment preview' using errcode = '22023';
  end if;
  select coalesce(array_agg(candidate.id order by candidate.created_at, candidate.id), '{}'::uuid[])
  into v_ids
  from (
    select s.id, s.created_at
    from public.supporter s
    where s.deleted_at is null
      and (
        (s.crm_assignee_user_id is null and v_include)
        or (s.crm_assignee_user_id is not null and s.crm_assignee_user_id = any(v_owners))
      )
    order by s.created_at, s.id
    limit 1000
  ) candidate;
  if cardinality(v_ids) = 0 then
    raise exception 'No records match this handoff source' using errcode = 'P0002';
  end if;
  v_operation := (
    public.create_crm_assignment_bulk_preview(
      p_actor, v_ids, p_assignee, p_filter_hash
    ) ->> 'operationId'
  )::uuid;
  with changed as (
    update public.crm_assignment_bulk_item i
    set status = 'skipped', reason_code = 'source_changed'
    where i.operation_id = v_operation
      and i.status = 'pending'
      and (
        (i.before_assignee is null and not v_include)
        or (i.before_assignee is not null and not (i.before_assignee = any(v_owners)))
      )
    returning i.supporter_id
  )
  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  select p_actor, 'crm_assignment_bulk.item_result', 'crm_assignment_bulk_item',
    changed.supporter_id::text,
    jsonb_build_object(
      'operationId', v_operation,
      'status', 'skipped',
      'reasonCode', 'source_changed'
    )
  from changed;
  get diagnostics v_changed = row_count;
  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  values (
    p_actor,
    'admin_handoff.preview',
    'crm_assignment_bulk_operation',
    v_operation::text,
    jsonb_build_object(
      'domain', 'supporter',
      'sourceOwners', to_jsonb(v_owners),
      'includeUnassigned', v_include,
      'assigneeUserId', p_assignee,
      'selectionCount', cardinality(v_ids),
      'sourceChangedCount', v_changed
    )
  );
  return public.get_crm_assignment_bulk_operation(p_actor, v_operation);
end;
$function$;

revoke all on function public.create_crm_assignment_handoff_preview(
  uuid,uuid[],boolean,uuid,text
) from public, anon, authenticated, service_role;
grant execute on function public.create_crm_assignment_handoff_preview(
  uuid,uuid[],boolean,uuid,text
) to service_role;

create or replace function public.create_sponsorship_followup_handoff_preview(
  p_actor uuid,
  p_source_owners uuid[],
  p_include_unassigned boolean,
  p_assignee uuid,
  p_filter_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owners uuid[];
  v_ids uuid[];
  v_operation uuid;
  v_changed integer := 0;
  v_include boolean := coalesce(p_include_unassigned, false);
begin
  perform private.require_sponsorship_followup_bulk_user(p_actor);
  perform private.require_sponsorship_followup_bulk_user(p_assignee);
  if coalesce(p_filter_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid follow-up bulk preview' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct owner_id), '{}'::uuid[]) into v_owners
  from unnest(coalesce(p_source_owners, '{}'::uuid[])) owner_id
  where owner_id is not null;
  if cardinality(v_owners) < 1 and not v_include then
    raise exception 'Invalid follow-up bulk preview' using errcode = '22023';
  end if;
  select coalesce(array_agg(candidate.id order by candidate.created_at, candidate.id), '{}'::uuid[])
  into v_ids
  from (
    select p.id, p.created_at
    from public.sponsorship_pledge p
    where p.status = 'needs_followup'
      and (
        (p.followup_assignee_user_id is null and v_include)
        or (p.followup_assignee_user_id is not null
          and p.followup_assignee_user_id = any(v_owners))
      )
    order by p.created_at, p.id
    limit 1000
  ) candidate;
  if cardinality(v_ids) = 0 then
    raise exception 'No records match this handoff source' using errcode = 'P0002';
  end if;
  v_operation := (
    public.create_sponsorship_followup_bulk_preview(
      p_actor, v_ids, p_assignee, p_filter_hash
    ) ->> 'operationId'
  )::uuid;
  with changed as (
    update public.sponsorship_followup_bulk_item i
    set status = 'skipped', reason_code = 'source_changed'
    where i.operation_id = v_operation
      and i.status = 'pending'
      and (
        (i.before_assignee is null and not v_include)
        or (i.before_assignee is not null and not (i.before_assignee = any(v_owners)))
      )
    returning i.pledge_id
  )
  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  select p_actor, 'sponsorship_followup_bulk.item_result', 'sponsorship_followup_bulk_item',
    changed.pledge_id::text,
    jsonb_build_object(
      'operationId', v_operation,
      'status', 'skipped',
      'reasonCode', 'source_changed'
    )
  from changed;
  get diagnostics v_changed = row_count;
  insert into public.audit_log(actor_user_id, action, entity, entity_id, detail)
  values (
    p_actor,
    'admin_handoff.preview',
    'sponsorship_followup_bulk_operation',
    v_operation::text,
    jsonb_build_object(
      'domain', 'sponsorship',
      'sourceOwners', to_jsonb(v_owners),
      'includeUnassigned', v_include,
      'assigneeUserId', p_assignee,
      'selectionCount', cardinality(v_ids),
      'sourceChangedCount', v_changed
    )
  );
  return public.get_sponsorship_followup_bulk_operation(p_actor, v_operation);
end;
$function$;

revoke all on function public.create_sponsorship_followup_handoff_preview(
  uuid,uuid[],boolean,uuid,text
) from public, anon, authenticated, service_role;
grant execute on function public.create_sponsorship_followup_handoff_preview(
  uuid,uuid[],boolean,uuid,text
) to service_role;
