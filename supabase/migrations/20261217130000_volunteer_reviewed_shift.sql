create function public.volunteer_review_shift(p_actor uuid, p_command jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  action text := p_command->>'action';
  template text := p_command->>'template_key';
  shift_date date := (p_command->>'date')::date;
  expected_version uuid;
  version_row public.volunteer_policy_version%rowtype;
  receipt public.volunteer_command_result%rowtype;
  candidate_body jsonb;
  starts timestamptz;
  ends timestamptz;
begin
  perform public.volunteer_policy_admin(p_actor);
  if action is null or action not in ('preview_shift', 'generate')
    or template is null or shift_date is null then
    raise exception 'invalid_reviewed_shift' using errcode = '22023';
  end if;

  if action = 'generate' then
    expected_version := (p_command->>'expected_policy_version_id')::uuid;
    if expected_version is null or p_command->>'idempotency_key' is null then
      raise exception 'shift_confirmation_required' using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('volunteer-domain', 0));
    select * into receipt from public.volunteer_command_result
    where actor_user_id = p_actor and operation = 'generate'
      and idempotency_key = (p_command->>'idempotency_key')::uuid;
    if found then
      if receipt.payload_hash <> md5(p_command::text) then
        return jsonb_build_object('kind','conflict','reason','idempotency_payload_changed');
      end if;
      return receipt.result;
    end if;
  end if;

  select v.* into version_row
  from public.volunteer_policy_schedule s
  join public.volunteer_policy_version v on v.id = s.version_id
  cross join lateral (
    select (shift_date + (v.body#>>'{schedule,start_time}')::time)
      at time zone (v.body->>'timezone') as shift_start
  ) candidate
  where s.template_key = template and candidate.shift_start >= s.effective_from
    and (s.effective_until is null or candidate.shift_start < s.effective_until)
  order by s.effective_from desc limit 1;
  if not found then
    return jsonb_build_object('kind','invalid','issues','["no_published_policy_for_date"]'::jsonb);
  end if;
  if action = 'generate' and expected_version is distinct from version_row.id then
    return jsonb_build_object('kind','conflict','reason','policy_version_changed');
  end if;

  candidate_body := version_row.body;
  starts := (shift_date + (candidate_body#>>'{schedule,start_time}')::time) at time zone (candidate_body->>'timezone');
  ends := (shift_date + (candidate_body#>>'{schedule,end_time}')::time) at time zone (candidate_body->>'timezone');
  if starts <= clock_timestamp()
    or (candidate_body#>>'{schedule,enabled}')::boolean is not true
    or not (candidate_body#>'{schedule,weekdays}' @> jsonb_build_array(extract(dow from shift_date)::integer))
    or candidate_body#>'{schedule,excluded_dates}' ? shift_date::text
    or shift_date < (candidate_body#>>'{schedule,effective_from}')::date
    or shift_date > (candidate_body#>>'{schedule,effective_until}')::date then
    return jsonb_build_object('kind','invalid','issues','["date_closed"]'::jsonb);
  end if;
  if exists(select 1 from public.volunteer_activity where template_key=template and starts_at=starts) then
    return jsonb_build_object('kind','conflict','reason','session_already_generated');
  end if;
  if exists (
    select 1
    from jsonb_array_elements(candidate_body->'daily_limits') as limit_rule(rule)
    join public.volunteer_daily_policy_binding binding
      on binding.service_date = shift_date
      and binding.scope_key = (case when rule->>'scope' = 'all_shelters_day' then 'all'
        else candidate_body->>'shelter' end) || ':' || (rule->>'key')
    cross join lateral (
      select coalesce(jsonb_agg(value order by (value->>'priority')::integer),'[]'::jsonb) as rules
      from jsonb_array_elements(candidate_body->'release_rules')
      where value#>>'{action,type}' = 'relax_quota'
        and value#>>'{action,scope}' = rule->>'scope'
        and value#>>'{action,quota}' = rule->>'key'
    ) releases
    where binding.timezone is distinct from candidate_body->>'timezone'
      or not ((binding.body = rule and binding.release_rules = releases.rules)
        or (binding.source_body = rule and binding.source_release_rules = releases.rules))
  ) then
    return jsonb_build_object('kind','conflict','reason','daily_scope_requires_review');
  end if;

  if action = 'generate' then
    return public.volunteer_policy_command(p_actor, p_command);
  end if;

  return jsonb_build_object('kind','shift_preview','policy_version_id',version_row.id,
    'template_key',template,'date',shift_date,'title',candidate_body->>'name',
    'starts_at',starts,'ends_at',ends,'location',candidate_body#>>'{schedule,location}',
    'capacity',(candidate_body#>>'{capacity,volunteers,value}')::integer,
    'minimum_age',(candidate_body#>>'{eligibility,min_age}')::integer,
    'eligible_tiers',candidate_body#>'{eligibility,allowed_tiers}',
    'credentials',candidate_body#>'{eligibility,credentials}',
    'auto_approve',(candidate_body#>>'{booking,auto_approve}')::boolean,
    'registration_modes',jsonb_build_array('individual'));
end;
$$;

revoke all on function public.volunteer_review_shift(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.volunteer_review_shift(uuid,jsonb) to service_role;
