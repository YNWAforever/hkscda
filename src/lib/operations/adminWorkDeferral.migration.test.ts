import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { releaseManifest } from "./releaseManifest";

const sql = readFileSync("supabase/migrations/20261221150000_admin_work_deferral.sql", "utf8");

test("Sprint 15B table and RPCs are declared and service-role-only", () => {
  const table = releaseManifest.find(
    (item) => item.kind === "table" && item.name === "admin_work_deferral",
  );
  expect(table).toMatchObject({
    kind: "table",
    rls: true,
    grants: { service_role: ["SELECT"] },
  });
  for (const name of ["set_admin_work_deferral", "admin_personal_assigned_followups"]) {
    expect(releaseManifest.some((item) => item.kind === "function" && item.name === name)).toBe(
      true,
    );
  }
  expect(sql).toContain("alter table public.admin_work_deferral enable row level security;");
  expect(sql).toContain(
    "revoke all on table public.admin_work_deferral from public, anon, authenticated, service_role;",
  );
  expect(sql).not.toMatch(
    /grant [^;]+ on table public\.admin_work_deferral to\s+(anon|authenticated)/i,
  );
  expect(sql).toContain("grant select on table public.admin_work_deferral to service_role;");
});

test("deferral writes are pinned, audited, Hong Kong bounded and never touch the follow-up", () => {
  const setFunction = sql.slice(
    sql.indexOf("create or replace function public.set_admin_work_deferral"),
    sql.indexOf("revoke all on function public.set_admin_work_deferral"),
  );
  expect(setFunction).toContain("security definer");
  expect(setFunction).toContain("set search_path = ''");
  expect(setFunction).toContain("pg_catalog.timezone('Asia/Hong_Kong', pg_catalog.now())::date");
  expect(setFunction).toContain("v_until_date < v_today_hk + 1");
  expect(setFunction).toContain("v_until_date > v_today_hk + 30");
  expect(setFunction).toContain("v_existing.returned_at is null");
  expect(setFunction).toContain("v_existing.deferred_until = p_until");
  expect(setFunction).toContain("v_existing.reason = v_reason");
  expect(setFunction).toContain("'admin_work_deferral.set'");
  expect(setFunction).toContain("'admin_work_deferral.cleared'");
  expect(setFunction).toContain("where actor_user_id = p_actor");
  expect(sql).not.toMatch(/update\s+public\.adoption_followup/i);
  expect(sql).not.toMatch(/delete\s+from\s+public\.adoption_followup/i);
  expect(sql).toContain("for update;");
  expect(sql).toContain("for share;");
});

test("the personal read stays stable and every active deferral is returned", () => {
  const readFunction = sql.slice(
    sql.indexOf("create or replace function public.admin_personal_assigned_followups"),
    sql.indexOf("revoke all on function public.admin_personal_assigned_followups"),
  );
  expect(readFunction).toContain("stable");
  expect(readFunction).not.toMatch(/for (?:share|update)/i);
  expect(readFunction).toContain("order by deferred_until asc, due_at asc nulls last, id");
  expect(readFunction).not.toContain("limit 20");
  expect(readFunction).toContain("returned_reason");
  expect(readFunction).toContain("returnReason");
});

test("follow-up and case updates return active reminders with a concrete reason", () => {
  for (const fragment of [
    "private.return_followup_deferrals",
    "private.return_case_deferrals",
    "private.delete_followup_deferrals",
    "adoption_followup_return_deferrals",
    "adoption_case_return_deferrals",
    "adoption_followup_delete_deferrals",
    "'reassigned'",
    "'priority_changed'",
    "'due_soon'",
    "'overdue'",
    "'completed'",
    "'closed'",
    "'case_closed'",
  ]) {
    expect(sql).toContain(fragment);
  }
  for (const forbidden of ["volunteer_activity", "volunteer_policy", "generation_days"]) {
    expect(sql).not.toContain(forbidden);
  }
});
