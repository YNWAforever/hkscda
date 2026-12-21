import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { releaseManifest } from "./releaseManifest";

const sql = readFileSync(
  "supabase/migrations/20261221120000_team_coverage_and_guided_handoff.sql",
  "utf8",
);

const NEW_FUNCTIONS = [
  {
    name: "admin_team_coverage",
    signature: "public.admin_team_coverage(uuid)",
  },
  {
    name: "create_adoption_assignment_handoff_preview",
    signature:
      "public.create_adoption_assignment_handoff_preview(\n  uuid,uuid[],boolean,uuid,uuid,integer,text\n)",
  },
  {
    name: "create_crm_assignment_handoff_preview",
    signature: "public.create_crm_assignment_handoff_preview(\n  uuid,uuid[],boolean,uuid,text\n)",
  },
  {
    name: "create_sponsorship_followup_handoff_preview",
    signature:
      "public.create_sponsorship_followup_handoff_preview(\n  uuid,uuid[],boolean,uuid,text\n)",
  },
];

test("Sprint 14 RPCs are service-role-only with pinned search paths", () => {
  for (const entry of NEW_FUNCTIONS) {
    expect(
      releaseManifest.some((item) => item.kind === "function" && item.name === entry.name),
    ).toBe(true);
  }
  expect(sql.match(/security definer/g)?.length).toBeGreaterThanOrEqual(4);
  expect(sql.match(/set search_path = '/g)?.length).toBeGreaterThanOrEqual(4);
  for (const entry of NEW_FUNCTIONS) {
    expect(sql).toContain(`revoke all on function ${entry.signature}`);
    expect(sql).toContain(`grant execute on function ${entry.signature} to service_role`);
  }
  expect(sql.match(/from public, anon, authenticated, service_role/g)?.length).toBe(4);
  expect(sql).not.toMatch(/grant execute[^;]*to\s+(public|anon|authenticated)/i);
});

test("coverage and handoff migration does not publish volunteer work or add generic assignment writes", () => {
  for (const forbidden of [
    "volunteer_activity",
    "volunteer_policy",
    "volunteer_review_shift",
    "generation_days",
    "update public.adoption_case set assigned_to",
    "update public.supporter set crm_assignee_user_id",
    "update public.sponsorship_pledge set followup_assignee_user_id",
  ]) {
    expect(sql).not.toContain(forbidden);
  }
  expect(sql).toContain("source_changed");
  expect(sql).toContain("private.crm_matching_supporters");
});

test("coverage payload stays counts-only and source matching is enforced before apply", () => {
  const coverageFunction = sql.slice(
    sql.indexOf("create or replace function public.admin_team_coverage"),
    sql.indexOf("revoke all on function public.admin_team_coverage"),
  );
  expect(sql).toContain("'ownerId', owner_id");
  expect(sql).toContain("'accountState', account_state");
  expect(coverageFunction).not.toContain("applicant_name");
  expect(coverageFunction).not.toContain("supporter_phone");
  expect(coverageFunction).not.toContain("provider_ref");
  expect(sql).toContain("i.before_assignee is null and not v_include");
  expect(sql).toContain(
    "i.before_assignee is not null and not (i.before_assignee = any(v_owners))",
  );
});
