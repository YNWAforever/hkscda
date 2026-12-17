begin;

do $$
declare
  admin_actor uuid := gen_random_uuid();
  staff_actor uuid := gen_random_uuid();
  test_template text := 'reviewed-shift-test';
  service_day date := (now() at time zone 'Asia/Hong_Kong')::date + 40;
  policy jsonb;
  draft_preview jsonb;
  first_version uuid;
  second_version uuid;
  preview jsonb;
  confirmation jsonb;
  published jsonb;
begin
  insert into auth.users(id,email) values
    (admin_actor, admin_actor || '@fixture.invalid'), (staff_actor, staff_actor || '@fixture.invalid');
  insert into public.admin_user(auth_user_id,email,role,status) values
    (admin_actor, admin_actor || '@fixture.invalid','admin','active'),
    (staff_actor, staff_actor || '@fixture.invalid','staff','active');

  select body || jsonb_build_object('template_key',test_template,'name','Reviewed shift fixture')
    into strict policy from public.volunteer_policy_draft where template_key='cat-afternoon-chores';
  policy := jsonb_set(policy,'{schedule,generation_days}','0'::jsonb);
  perform public.volunteer_policy_command(admin_actor,jsonb_build_object(
    'action','save','template_key',test_template,'expected_revision',0,'body',policy));
  draft_preview := public.volunteer_policy_command(admin_actor,jsonb_build_object(
    'action','preview','template_key',test_template,'expected_revision',1,
    'effective_from', service_day::timestamp at time zone 'Asia/Hong_Kong',
    'effective_until',null,'activity_ids','[]'::jsonb));
  first_version := (public.volunteer_policy_command(admin_actor,jsonb_build_object(
    'action','publish','preview_id',draft_preview->>'preview_id','reason','Local preview test',
    'idempotency_key',gen_random_uuid()))->>'version_id')::uuid;

  begin
    perform public.volunteer_review_shift(staff_actor,jsonb_build_object(
      'action','preview_shift','template_key',test_template,'date',service_day));
    raise exception 'Staff reached the admin preview';
  exception when insufficient_privilege then null;
  end;
  preview := public.volunteer_review_shift(admin_actor,jsonb_build_object(
    'action','preview_shift','template_key',test_template,'date',service_day));
  if preview->>'kind' is distinct from 'shift_preview'
    or (preview->>'policy_version_id')::uuid is distinct from first_version
    or (preview->>'capacity')::int is distinct from 5
    or preview->'registration_modes' is distinct from '["individual"]'::jsonb
    or exists(select 1 from public.volunteer_activity where template_key=test_template) then
    raise exception 'Bad preview or preview created a session: %', preview;
  end if;
  confirmation := jsonb_build_object('action','generate','template_key',test_template,
    'date',service_day,'expected_policy_version_id',first_version,'idempotency_key',gen_random_uuid());

  policy := jsonb_set(policy,'{capacity,volunteers,value}','4'::jsonb);
  perform public.volunteer_policy_command(admin_actor,jsonb_build_object(
    'action','save','template_key',test_template,'expected_revision',1,'body',policy));
  draft_preview := public.volunteer_policy_command(admin_actor,jsonb_build_object(
    'action','preview','template_key',test_template,'expected_revision',2,
    'effective_from',service_day::timestamp at time zone 'Asia/Hong_Kong',
    'effective_until',null,'activity_ids','[]'::jsonb));
  second_version := (public.volunteer_policy_command(admin_actor,jsonb_build_object(
    'action','publish','preview_id',draft_preview->>'preview_id','reason','Change the fixture capacity',
    'idempotency_key',gen_random_uuid()))->>'version_id')::uuid;
  if public.volunteer_review_shift(admin_actor,confirmation)->>'reason' is distinct from 'policy_version_changed'
    or exists(select 1 from public.volunteer_activity where template_key=test_template) then
    raise exception 'Confirmation accepted a stale policy';
  end if;

  confirmation := confirmation || jsonb_build_object('expected_policy_version_id',second_version);
  begin
    perform public.volunteer_review_shift(staff_actor,confirmation);
    raise exception 'Staff reached the publish command';
  exception when insufficient_privilege then null;
  end;
  published := public.volunteer_review_shift(admin_actor,confirmation);
  if published->>'kind' is distinct from 'generated'
    or public.volunteer_review_shift(admin_actor,confirmation) is distinct from published
    or (select count(*) from public.volunteer_activity where template_key=test_template
      and policy_version_id=second_version and capacity=4 and status='published')<>1
    or (select body#>>'{schedule,generation_days}' from public.volunteer_policy_version
      where id=second_version) is distinct from '0' then
    raise exception 'Publish, idempotent retry or scheduler settings failed: %', published;
  end if;
  if public.volunteer_review_shift(admin_actor,jsonb_build_object(
    'action','preview_shift','template_key',test_template,'date',service_day
  ))->>'reason' is distinct from 'session_already_generated' then
    raise exception 'Existing session was not detected';
  end if;
end $$;

rollback;
