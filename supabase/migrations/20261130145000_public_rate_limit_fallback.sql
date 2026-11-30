-- Public form submissions must stay rate limited when the Redis limiter cannot answer.
--
-- Every public POST that accepts a user-submitted form calls enforceRateLimit with
-- `requireAvailability: true`, so it fails closed when Upstash is unreachable or its
-- credentials stop working. That is the right default, but a provider outage then turns
-- every such endpoint into a 503 and no form on the site can be submitted.
--
-- This adds a private, service-role-only counter the endpoints can consult only when the
-- Redis limiter reports that it is unavailable. The primary limiter still decides every
-- request it can answer: a real denial is never retried against this table, so the
-- effective limit is the stricter of the two. The table is bounded (one row per scope and
-- hashed subject) and rows expire with their window.

create table private.public_rate_limit_bucket (
  scope text not null check (scope ~ '^[a-z0-9_.:-]{1,64}$'),
  subject_hash text not null check (subject_hash ~ '^[0-9a-f]{64}$'),
  window_start timestamptz not null,
  hits integer not null check (hits between 1 and 1000),
  primary key (scope, subject_hash)
);

create index public_rate_limit_bucket_expiry
  on private.public_rate_limit_bucket (window_start);

alter table private.public_rate_limit_bucket enable row level security;
revoke all on private.public_rate_limit_bucket from public, anon, authenticated;
grant usage on schema private to service_role;
grant select, insert, update, delete on private.public_rate_limit_bucket to service_role;

create function public.consume_public_rate_limit(
  p_scope text,
  p_subject_hash text,
  p_limit integer,
  p_window_seconds integer
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_window interval;
  v_start timestamptz;
  v_allowed boolean;
begin
  if p_scope is null or p_scope !~ '^[a-z0-9_.:-]{1,64}$' then
    raise exception 'invalid_public_rate_limit_scope' using errcode = '22023';
  end if;
  if p_subject_hash is null or p_subject_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_public_rate_limit_subject' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'invalid_public_rate_limit_limit' using errcode = '22023';
  end if;
  if p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'invalid_public_rate_limit_window' using errcode = '22023';
  end if;
  v_window := pg_catalog.make_interval(secs => p_window_seconds);

  -- Keep the table small without scanning it: drop a bounded batch of expired rows.
  delete from private.public_rate_limit_bucket b
  using (
    select scope, subject_hash from private.public_rate_limit_bucket
    where window_start < v_now - v_window - v_window
    order by window_start limit 64 for update skip locked
  ) expired
  where b.scope = expired.scope and b.subject_hash = expired.subject_hash;

  insert into private.public_rate_limit_bucket as b (scope, subject_hash, window_start, hits)
  values (p_scope, p_subject_hash, v_now, 1)
  on conflict (scope, subject_hash) do update set
    window_start = case when b.window_start <= v_now - v_window then v_now else b.window_start end,
    hits = case when b.window_start <= v_now - v_window then 1 else b.hits + 1 end
  where b.window_start <= v_now - v_window or b.hits < p_limit
  returning b.window_start into v_start;
  v_allowed := found;

  if not v_allowed then
    select b.window_start into strict v_start
    from private.public_rate_limit_bucket b
    where b.scope = p_scope and b.subject_hash = p_subject_hash;
  end if;

  return pg_catalog.jsonb_build_object(
    'ok', v_allowed,
    'reset', pg_catalog.floor(pg_catalog.date_part('epoch', v_start + v_window) * 1000)::bigint
  );
end;
$$;

revoke all on function public.consume_public_rate_limit(text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_public_rate_limit(text, text, integer, integer)
  to service_role;
