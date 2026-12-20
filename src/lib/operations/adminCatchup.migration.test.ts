import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migrations/20261220100000_admin_catchup_state.sql", "utf8");

test("catch-up cursor table is service-role-only with role-safe state and RLS", () => {
  expect(sql).toContain("create table if not exists public.admin_catchup_state");
  expect(sql).toContain(
    "auth_user_id uuid primary key references auth.users(id) on delete cascade",
  );
  expect(sql).toContain("role text not null check (role in ('staff', 'treasurer', 'admin'))");
  expect(sql).toContain("last_caught_up_at timestamptz not null");
  expect(sql).toContain("health_snapshot jsonb not null default '{}'::jsonb");
  expect(sql).toContain("alter table public.admin_catchup_state enable row level security");
  expect(sql).toMatch(
    /revoke all on table public\.admin_catchup_state from public, anon, authenticated;/,
  );
  expect(sql).toContain(
    "grant select, insert, update on table public.admin_catchup_state to service_role;",
  );
  expect(sql).toMatch(/create trigger set_updated_at before update on public\.admin_catchup_state/);
});

test("catch-up adds only the timestamp indexes used by its bounded delta queries", () => {
  expect(sql).toContain(
    'create index if not exists audit_log_actor_timestamp_idx\n  on public.audit_log (actor_user_id, "timestamp" desc);',
  );
  expect(sql).toContain(
    "create index if not exists adoption_case_assignee_updated_idx\n  on public.adoption_case (assigned_to, updated_at desc)\n  where assigned_to is not null and closed_at is null;",
  );
});

test("catch-up migration has no volunteer mutation or publication statements", () => {
  for (const forbidden of [
    "volunteer_activity",
    "volunteer_policy",
    "volunteer_policy_schedule",
    "volunteer_review_shift",
    "generation_days",
  ]) {
    expect(sql).not.toContain(forbidden);
  }
});
