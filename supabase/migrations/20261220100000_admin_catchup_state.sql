-- Sprint 10B: per-actor catch-up cursor for Today's since-last-visit digest.
-- This table stores only the actor's last explicit "mark caught up" time, the role
-- used for that baseline, and the small read-only Setup Health state snapshot.

create table if not exists public.admin_catchup_state (
  auth_user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('staff', 'treasurer', 'admin')),
  last_caught_up_at timestamptz not null,
  health_snapshot jsonb not null default '{}'::jsonb
    check (pg_catalog.jsonb_typeof(health_snapshot) = 'object'),
  updated_at timestamptz not null default now()
);

comment on table public.admin_catchup_state is
  'Per-actor Today catch-up baseline. No business records are stored here.';

alter table public.admin_catchup_state enable row level security;
revoke all on table public.admin_catchup_state from public, anon, authenticated;
grant select, insert, update on table public.admin_catchup_state to service_role;

drop trigger if exists set_updated_at on public.admin_catchup_state;
create trigger set_updated_at before update on public.admin_catchup_state
  for each row execute function public.set_updated_at();

create index if not exists audit_log_actor_timestamp_idx
  on public.audit_log (actor_user_id, "timestamp" desc);

create index if not exists adoption_case_assignee_updated_idx
  on public.adoption_case (assigned_to, updated_at desc)
  where assigned_to is not null and closed_at is null;
