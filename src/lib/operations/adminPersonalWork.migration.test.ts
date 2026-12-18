import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { releaseManifest } from "./releaseManifest";

const sql = readFileSync(
  "supabase/migrations/20261219090000_admin_case_progress_and_personal_work.sql",
  "utf8",
);

test("case progress migration adds optimistic revision columns with non-negative defaults", () => {
  expect(sql).toContain(
    "alter table public.adoption_case\n  add column if not exists assessment_revision integer not null default 0",
  );
  expect(sql).toContain(
    "alter table public.animal_match\n  add column if not exists revision integer not null default 0",
  );
});

test("assessment and match revision RPCs are service-role-only atomic audited functions", () => {
  for (const functionName of ["save_adoption_case_assessment", "revise_adoption_case_match"]) {
    expect(sql).toContain(`create or replace function public.${functionName}`);
  }
  expect(sql).toContain("raise exception 'assessment_conflict' using errcode = '40001';");
  expect(sql).toContain("raise exception 'match_conflict' using errcode = '40001';");
  expect(sql).toContain("'adoption_case.assessment_save'");
  expect(sql).toContain("'animal_match.update'");
  expect(sql).not.toContain(
    "insert into public.audit_log (actor_user_id, action, entity, entity_id, detail)\n  values (null",
  );
  for (const signature of [
    "save_adoption_case_assessment(uuid,uuid,uuid,text,jsonb,integer)",
    "revise_adoption_case_match(uuid,uuid,uuid,uuid,integer,text)",
  ]) {
    expect(sql).toContain(
      `revoke all on function public.${signature}\n  from public, anon, authenticated, service_role;`,
    );
    expect(sql).toContain(`grant execute on function public.${signature}\n  to service_role;`);
  }
});

test("waiting and activity RPCs derive ownership from the active admin actor", () => {
  expect(sql).toContain("create or replace function public.admin_waiting_on_me(");
  expect(sql).toContain("create or replace function public.admin_my_activity(");
  expect(sql).toContain("where auth_user_id = p_actor and status = 'active'");
  expect(sql).toContain("'role', actor.role");
  expect(sql).toContain("null::integer as amount_cents");
  expect(sql).toContain("a.actor_user_id = p_actor");
  expect(sql).not.toContain("'detail', a.detail");
  for (const signature of [
    "admin_waiting_on_me(uuid,integer)",
    "admin_my_activity(uuid,integer)",
  ]) {
    expect(sql).toContain(
      `revoke all on function public.${signature}\n  from public, anon, authenticated, service_role;`,
    );
    expect(sql).toContain(`grant execute on function public.${signature} to service_role;`);
  }
});

test("release manifest declares the new functions and additive columns", () => {
  const functions = releaseManifest
    .filter((item) => item.kind === "function")
    .map((item) => item.name);
  const columns = releaseManifest
    .filter((item) => item.kind === "column")
    .map((item) => `${item.table}.${item.name}`);
  expect(functions).toContain("save_adoption_case_assessment");
  expect(functions).toContain("revise_adoption_case_match");
  expect(functions).toContain("admin_waiting_on_me");
  expect(functions).toContain("admin_my_activity");
  expect(columns).toContain("adoption_case.assessment_revision");
  expect(columns).toContain("animal_match.revision");
});
