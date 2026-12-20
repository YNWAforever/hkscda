import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migrations/20261220120000_admin_onboarding_state.sql", "utf8");

test("onboarding state is private, role-scoped and service-role only", () => {
  expect(sql).toContain("create table if not exists public.admin_onboarding_state");
  expect(sql).toContain("references auth.users(id) on delete cascade");
  expect(sql).toContain("alter table public.admin_onboarding_state enable row level security");
  expect(sql).toContain(
    "revoke all on table public.admin_onboarding_state from public, anon, authenticated",
  );
  expect(sql).toContain(
    "grant select, insert, update on table public.admin_onboarding_state to service_role",
  );
  expect(sql).toContain("pg_catalog.jsonb_typeof(completed_steps) = 'array'");
});

test("onboarding update RPC is atomic, role-guarded and pins its search path", () => {
  expect(sql).toContain("create or replace function public.update_admin_onboarding_state(");
  expect(sql).toContain("security invoker");
  expect(sql).toContain("set search_path = public, pg_temp");
  expect(sql).toContain("for update");
  expect(sql).toContain("from public.admin_user");
  expect(sql).toContain("and status = 'active'");
  expect(sql).toContain("and role = p_role");
  expect(sql).toContain("p_action not in ('complete_step', 'dismiss', 'reopen')");
  expect(sql).toContain("not (p_step_id = any(v_allowed))");
  expect(sql).toContain(
    "revoke all on function public.update_admin_onboarding_state(uuid, text, text, text, timestamptz)\n  from public, anon, authenticated",
  );
  expect(sql).toContain(
    "grant execute on function public.update_admin_onboarding_state(uuid, text, text, text, timestamptz)\n  to service_role",
  );
});
