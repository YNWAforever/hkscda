-- Keep both adoption POST endpoints rate-limited if their Redis provider is unavailable.
create table private.adoption_rate_limit_bucket (
  scope text not null check (scope in ('photos', 'application')),
  subject_hash text not null check (subject_hash ~ '^[0-9a-f]{64}$'),
  window_start timestamptz not null,
  hits integer not null check (hits between 1 and 10),
  primary key (scope, subject_hash)
);
create index adoption_rate_limit_bucket_expiry
  on private.adoption_rate_limit_bucket (window_start);

alter table private.adoption_rate_limit_bucket enable row level security;
revoke all on private.adoption_rate_limit_bucket from public, anon, authenticated;
grant usage on schema private to service_role;
grant select, insert, update, delete on private.adoption_rate_limit_bucket to service_role;

create function public.consume_adoption_rate_limit(p_scope text, p_subject_hash text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_window interval := interval '1 minute';
  v_limit integer;
  v_start timestamptz;
  v_allowed boolean;
begin
  case p_scope
    when 'photos' then v_limit := 10;
    when 'application' then v_limit := 5;
    else raise exception 'invalid_adoption_rate_limit_scope' using errcode = '22023';
  end case;
  if p_subject_hash is null or p_subject_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_adoption_rate_limit_subject' using errcode = '22023';
  end if;

  delete from private.adoption_rate_limit_bucket b
  using (
    select scope, subject_hash from private.adoption_rate_limit_bucket
    where window_start < v_now - interval '10 minutes'
    order by window_start limit 64 for update skip locked
  ) expired
  where b.scope = expired.scope and b.subject_hash = expired.subject_hash;

  insert into private.adoption_rate_limit_bucket as b (scope, subject_hash, window_start, hits)
  values (p_scope, p_subject_hash, v_now, 1)
  on conflict (scope, subject_hash) do update set
    window_start = case when b.window_start <= v_now - v_window then v_now else b.window_start end,
    hits = case when b.window_start <= v_now - v_window then 1 else b.hits + 1 end
  where b.window_start <= v_now - v_window or b.hits < v_limit
  returning b.window_start into v_start;
  v_allowed := found;

  if not v_allowed then
    select b.window_start into strict v_start from private.adoption_rate_limit_bucket b
    where b.scope = p_scope and b.subject_hash = p_subject_hash;
  end if;
  return pg_catalog.jsonb_build_object(
    'ok', v_allowed,
    'reset', floor(extract(epoch from v_start + v_window) * 1000)::bigint
  );
end;
$$;

revoke all on function public.consume_adoption_rate_limit(text, text) from public, anon, authenticated;
grant execute on function public.consume_adoption_rate_limit(text, text) to service_role;
