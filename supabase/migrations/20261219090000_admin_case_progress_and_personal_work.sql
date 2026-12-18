-- Sprint 3: safe case progress plus the signed-in actor's dashboard read models.
--
-- Assessment saves and match revisions carry an expected revision and write their audit
-- rows in the same transaction. The waiting and activity RPCs derive the role from the
-- active admin_user row instead of trusting a caller-supplied role.

alter table public.adoption_case
  add column if not exists assessment_revision integer not null default 0
  check (assessment_revision >= 0);

alter table public.animal_match
  add column if not exists revision integer not null default 0
  check (revision >= 0);

create or replace function public.save_adoption_case_assessment(
  p_case_id uuid,
  p_actor_user_id uuid,
  p_status_id uuid,
  p_note text,
  p_assessment jsonb,
  p_expected_revision integer
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor public.admin_user%rowtype;
  current_case public.adoption_case%rowtype;
  current_status public.coordinator_status%rowtype;
  target_status public.coordinator_status%rowtype;
  note_text text := pg_catalog.btrim(coalesce(p_note, ''));
  summary_text text := pg_catalog.btrim(coalesce(p_assessment->>'summary', ''));
  next_assessment jsonb;
  next_revision integer;
begin
  perform 1 from public.admin_user
  where auth_user_id = p_actor_user_id and status = 'active' and role in ('staff', 'admin')
  for share;
  if not found then
    raise exception 'Active staff or admin actor required' using errcode = '42501';
  end if;

  if p_assessment is null or pg_catalog.jsonb_typeof(p_assessment) <> 'object' then
    raise exception 'Invalid assessment payload' using errcode = '22023';
  end if;
  if summary_text = '' or pg_catalog.char_length(summary_text) > 4000 then
    raise exception 'Assessment summary required' using errcode = '22023';
  end if;
  if note_text = '' or pg_catalog.char_length(note_text) > 4000 then
    raise exception 'Assessment note required' using errcode = '22023';
  end if;
  if pg_catalog.char_length(coalesce(p_assessment->>'homeEnvironment', '')) > 2000
     or pg_catalog.char_length(coalesce(p_assessment->>'householdAgreement', '')) > 2000
     or pg_catalog.char_length(coalesce(p_assessment->>'petExperience', '')) > 2000
     or pg_catalog.char_length(coalesce(p_assessment->>'carePlan', '')) > 2000 then
    raise exception 'Assessment field too long' using errcode = '22023';
  end if;

  select * into current_case from public.adoption_case where id = p_case_id for update;
  if not found then
    raise exception 'Adoption case not found' using errcode = 'P0002';
  end if;
  if p_expected_revision is null or p_expected_revision <> current_case.assessment_revision then
    raise exception 'assessment_conflict' using errcode = '40001';
  end if;
  if exists (
    select 1 from public.successful_adoption
    where adoption_case_id = p_case_id and returned_at is null
  ) then
    raise exception 'Adoption case already finalized';
  end if;

  select * into current_status from public.coordinator_status where id = current_case.status_id;
  if current_status.is_closing or current_status.key = 'approved' then
    raise exception 'Adoption case is closed';
  end if;
  select * into target_status from public.coordinator_status
  where id = p_status_id and category = 'adoption_case' and is_active;
  if not found then
    raise exception 'Invalid case status' using errcode = '22023';
  end if;
  if target_status.is_closing
     or target_status.key in ('new', 'approved')
     or target_status.sort_order <= current_status.sort_order then
    raise exception 'Invalid assessment next status' using errcode = '22023';
  end if;

  next_assessment := coalesce(current_case.assessment, '{}'::jsonb) || p_assessment ||
    pg_catalog.jsonb_build_object(
      'version', 1,
      'summary', summary_text,
      'homeEnvironment', pg_catalog.btrim(coalesce(p_assessment->>'homeEnvironment', '')),
      'householdAgreement', pg_catalog.btrim(coalesce(p_assessment->>'householdAgreement', '')),
      'petExperience', pg_catalog.btrim(coalesce(p_assessment->>'petExperience', '')),
      'carePlan', pg_catalog.btrim(coalesce(p_assessment->>'carePlan', '')),
      'updatedAt', pg_catalog.clock_timestamp(),
      'updatedBy', p_actor_user_id
    );
  next_revision := current_case.assessment_revision + 1;

  update public.adoption_case
  set status_id = target_status.id,
      assessment = next_assessment,
      assessment_revision = next_revision
  where id = p_case_id;

  insert into public.coordinator_status_history (
    entity_type, entity_id, status_id, actor_user_id, note
  ) values (
    'adoption_case', p_case_id, target_status.id, p_actor_user_id, note_text
  );
  insert into public.audit_log (actor_user_id, action, entity, entity_id, detail)
  values (
    p_actor_user_id,
    'adoption_case.assessment_save',
    'adoption_case',
    p_case_id::text,
    pg_catalog.jsonb_build_object(
      'statusId', target_status.id,
      'previousStatusId', current_case.status_id,
      'revision', next_revision,
      'note', note_text
    )
  );

  return pg_catalog.jsonb_build_object(
    'id', p_case_id,
    'statusId', target_status.id,
    'assessmentRevision', next_revision,
    'assessment', next_assessment
  );
end;
$function$;

revoke all on function public.save_adoption_case_assessment(uuid,uuid,uuid,text,jsonb,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.save_adoption_case_assessment(uuid,uuid,uuid,text,jsonb,integer)
  to service_role;

create or replace function public.revise_adoption_case_match(
  p_case_id uuid,
  p_match_id uuid,
  p_actor_user_id uuid,
  p_status_id uuid,
  p_expected_revision integer,
  p_notes text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  current_match public.animal_match%rowtype;
  current_case public.adoption_case%rowtype;
  current_case_status public.coordinator_status%rowtype;
  target_status public.coordinator_status%rowtype;
  next_notes text := nullif(pg_catalog.btrim(coalesce(p_notes, '')), '');
  animal_status text;
  animal_retired_at timestamptz;
  approved_boolean boolean;
  result jsonb;
begin
  perform 1 from public.admin_user
  where auth_user_id = p_actor_user_id and status = 'active' and role in ('staff', 'admin')
  for share;
  if not found then
    raise exception 'Active staff or admin actor required' using errcode = '42501';
  end if;
  if pg_catalog.char_length(coalesce(next_notes, '')) > 2000 then
    raise exception 'Match notes too long' using errcode = '22023';
  end if;

  select * into target_status from public.coordinator_status where id = p_status_id and category = 'match';
  if not found then
    raise exception 'Invalid match status' using errcode = '22023';
  end if;
  if not target_status.is_active then
    raise exception 'Inactive match status' using errcode = '22023';
  end if;

  select * into current_match from public.animal_match
  where id = p_match_id and adoption_case_id = p_case_id
  for update;
  if not found then
    raise exception 'Match not found' using errcode = 'P0002';
  end if;
  if p_expected_revision is null or p_expected_revision <> current_match.revision then
    raise exception 'match_conflict' using errcode = '40001';
  end if;

  select * into current_case from public.adoption_case where id = p_case_id for update;
  if exists (
    select 1 from public.successful_adoption
    where adoption_case_id = p_case_id and returned_at is null
  ) then
    raise exception 'Adoption case already finalized';
  end if;
  select * into current_case_status from public.coordinator_status where id = current_case.status_id;
  if found and current_case_status.is_closing and current_case_status.key <> 'approved' then
    raise exception 'Adoption case is closed';
  end if;

  approved_boolean := target_status.key = 'approved';
  if approved_boolean then
    select status, retired_at into animal_status, animal_retired_at
    from public.animals where id = current_match.animal_id for share;
    if not found then
      raise exception 'Animal not found' using errcode = 'P0002';
    end if;
    if animal_retired_at is not null then
      raise exception 'Archived animal cannot be matched';
    end if;
    if animal_status is distinct from 'available' and animal_status is distinct from 'fostered' then
      raise exception 'Animal is not available for matching';
    end if;
    if exists (
      select 1
      from public.animal_match other_match
      join public.coordinator_status other_status on other_status.id = other_match.status_id
      where other_match.adoption_case_id = p_case_id
        and other_match.animal_id = current_match.animal_id
        and other_match.id <> current_match.id
        and (
          other_match.is_approved
          or not other_status.is_closing
          or other_status.key = 'approved'
        )
    ) then
      raise exception 'Animal already has an active match for this case';
    end if;
  end if;

  update public.animal_match
  set status_id = target_status.id,
      is_approved = approved_boolean,
      notes = next_notes,
      revision = current_match.revision + 1,
      updated_by = p_actor_user_id
  where id = p_match_id
  returning pg_catalog.to_jsonb(animal_match.*) into result;

  if current_match.status_id <> target_status.id then
    insert into public.coordinator_status_history (
      entity_type, entity_id, status_id, actor_user_id, note
    ) values ('animal_match', p_match_id, target_status.id, p_actor_user_id, null);
  end if;
  insert into public.audit_log (actor_user_id, action, entity, entity_id, detail)
  values (
    p_actor_user_id,
    'animal_match.update',
    'animal_match',
    p_match_id::text,
    pg_catalog.jsonb_build_object(
      'adoptionCaseId', p_case_id,
      'previousStatusId', current_match.status_id,
      'statusId', target_status.id,
      'isApproved', approved_boolean,
      'revision', current_match.revision + 1
    )
  );

  return result;
end;
$function$;

revoke all on function public.revise_adoption_case_match(uuid,uuid,uuid,uuid,integer,text)
  from public, anon, authenticated, service_role;
grant execute on function public.revise_adoption_case_match(uuid,uuid,uuid,uuid,integer,text)
  to service_role;

create or replace function public.admin_waiting_on_me(
  p_actor uuid,
  p_limit integer default 5
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  actor public.admin_user%rowtype;
  v_limit integer := greatest(1, least(coalesce(p_limit, 5), 20));
  v_total bigint := 0;
  v_items jsonb := '[]'::jsonb;
begin
  select * into actor from public.admin_user
  where auth_user_id = p_actor and status = 'active';
  if not found then
    raise exception 'Active admin actor required' using errcode = '42501';
  end if;

  if actor.role = 'admin' then
    with candidates as (
      select 'adoption_assignment'::text as kind, c.id as id, c.applicant_name as label,
             c.created_at as at, null::integer as amount_cents, null::text as provider,
             c.created_at as sort_at
      from public.adoption_case c
      where c.assigned_to is null and c.closed_at is null
      union all
      select 'adoption_approval', c.id, c.applicant_name, c.created_at,
             null::integer, null::text, c.created_at
      from public.adoption_case c
      join public.coordinator_status cs on cs.id = c.status_id
      where c.closed_at is null and c.assigned_to is not null
        and cs.category = 'adoption_case' and cs.key = 'matching' and cs.is_active
        and exists (
          select 1 from public.animal_match m
          join public.coordinator_status ms on ms.id = m.status_id
          where m.adoption_case_id = c.id
            and m.is_approved
            and ms.category = 'match' and ms.key = 'approved'
            and ms.is_active and ms.is_final
        )
    ),
    limited as (
      select candidates.*, count(*) over() as total_count
      from candidates
      order by sort_at asc, id asc
      limit v_limit
    )
    select coalesce(max(total_count), 0),
           coalesce(jsonb_agg(jsonb_build_object(
             'kind', kind, 'id', id, 'label', label, 'at', at,
             'amountCents', amount_cents, 'provider', provider
           ) order by sort_at asc, id asc), '[]'::jsonb)
      into v_total, v_items
    from limited;
  elsif actor.role = 'staff' then
    with candidates as (
      select 'followup_due'::text as kind, f.id as id, f.title as label,
             coalesce(f.due_at, f.created_at) as at, null::integer as amount_cents,
             null::text as provider, coalesce(f.due_at, f.created_at) as sort_at
      from public.adoption_followup f
      join public.coordinator_status fs on fs.id = f.status_id
      where f.completed_at is null
        and f.assigned_to in (p_actor::text, actor.email::text)
        and f.due_at is not null
        and f.due_at <= pg_catalog.now() + interval '24 hours'
        and fs.category = 'followup' and fs.is_active and not fs.is_closing and not fs.is_final
      union all
      select 'case_review', c.id, c.applicant_name, c.created_at,
             null::integer, null::text, c.created_at
      from public.adoption_case c
      join public.coordinator_status cs on cs.id = c.status_id
      where c.assigned_to = p_actor and c.closed_at is null
        and cs.category = 'adoption_case' and cs.key = 'new' and cs.is_active
    ),
    limited as (
      select candidates.*, count(*) over() as total_count
      from candidates
      order by sort_at asc, id asc
      limit v_limit
    )
    select coalesce(max(total_count), 0),
           coalesce(jsonb_agg(jsonb_build_object(
             'kind', kind, 'id', id, 'label', label, 'at', at,
             'amountCents', amount_cents, 'provider', provider
           ) order by sort_at asc, id asc), '[]'::jsonb)
      into v_total, v_items
    from limited;
  elsif actor.role = 'treasurer' then
    with candidates as (
      select 'payment_pending'::text as kind, p.id as id, p.provider as label,
             p.created_at as at, p.amount_cents as amount_cents, p.provider as provider,
             p.created_at as sort_at
      from public.payment p
      where p.status = 'pending'
      union all
      select 'sponsorship_proof_pending', spp.id, spp.payment_method, spp.created_at,
             spp.amount_cents, spp.payment_method, spp.created_at
      from public.sponsorship_payment_proof spp
      where spp.review_status = 'pending'
    ),
    limited as (
      select candidates.*, count(*) over() as total_count
      from candidates
      order by sort_at asc, id asc
      limit v_limit
    )
    select coalesce(max(total_count), 0),
           coalesce(jsonb_agg(jsonb_build_object(
             'kind', kind, 'id', id, 'label', label, 'at', at,
             'amountCents', amount_cents, 'provider', provider
           ) order by sort_at asc, id asc), '[]'::jsonb)
      into v_total, v_items
    from limited;
  end if;

  return pg_catalog.jsonb_build_object(
    'role', actor.role,
    'count', v_total,
    'items', v_items
  );
end;
$function$;

revoke all on function public.admin_waiting_on_me(uuid,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_waiting_on_me(uuid,integer) to service_role;

create or replace function public.admin_my_activity(
  p_actor uuid,
  p_limit integer default 8
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 8), 20));
  v_items jsonb;
  v_today jsonb;
  v_start timestamptz;
  v_end timestamptz;
begin
  perform 1 from public.admin_user
  where auth_user_id = p_actor and status = 'active';
  if not found then
    raise exception 'Active admin actor required' using errcode = '42501';
  end if;

  with recent as (
    select a.id, a.action, a.entity, a.entity_id, a.timestamp,
      case
        when a.entity = 'adoption_case'
          and a.entity_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
          then a.entity_id
        when a.entity = 'adoption_followup' then
          (select f.adoption_case_id::text from public.adoption_followup f
           where f.id::text = a.entity_id limit 1)
        when a.entity = 'animal_match' then
          (select m.adoption_case_id::text from public.animal_match m
           where m.id::text = a.entity_id limit 1)
        when a.entity = 'successful_adoption' then
          (select s.adoption_case_id::text from public.successful_adoption s
           where s.id::text = a.entity_id limit 1)
        else null
      end as case_id
    from public.audit_log a
    where a.actor_user_id = p_actor
    order by a.timestamp desc, a.id desc
    limit v_limit
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id,
    'action', action,
    'entity', entity,
    'entityId', entity_id,
    'occurredAt', timestamp,
    'caseId', case_id
  ) order by timestamp desc, id desc), '[]'::jsonb)
  into v_items
  from recent;

  v_start := pg_catalog.date_trunc(
    'day',
    pg_catalog.timezone('Asia/Hong_Kong', pg_catalog.now())
  ) at time zone 'Asia/Hong_Kong';
  v_end := v_start + interval '1 day';

  select coalesce(jsonb_agg(jsonb_build_object('action', action, 'count', action_count) order by action), '[]'::jsonb)
  into v_today
  from (
    select a.action, count(*)::bigint as action_count
    from public.audit_log a
    where a.actor_user_id = p_actor
      and a.timestamp >= v_start
      and a.timestamp < v_end
    group by a.action
  ) grouped_actions;

  return pg_catalog.jsonb_build_object(
    'items', v_items,
    'completedToday', v_today
  );
end;
$function$;

revoke all on function public.admin_my_activity(uuid,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_my_activity(uuid,integer) to service_role;
