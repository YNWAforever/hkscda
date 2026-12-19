import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { releaseManifest } from "./releaseManifest";
import { checkReleaseSchema } from "./releaseSchema";

const sql = readFileSync(
  "supabase/migrations/20261219100000_admin_task_overview_previews.sql",
  "utf8",
);

test("admin_task_overview_v2 is stable, service-role-only and preserves the count RPC", () => {
  expect(sql).toContain("create or replace function public.admin_task_overview_v2(p_role text)");
  expect(sql).toContain(
    "returns table (\n  task_key text,\n  item_count bigint,\n  oldest_at timestamptz,\n  previews jsonb\n)",
  );
  expect(sql).toContain("from public.admin_task_overview(p_role)");
  expect(sql).toContain("stable");
  expect(sql).toContain("security definer");
  expect(sql).toContain("set search_path = public, pg_temp");
  expect(sql).toMatch(
    /revoke all on function public\.admin_task_overview_v2\(text\)\s+from public, anon, authenticated, service_role;/,
  );
  expect(sql).toContain(
    "grant execute on function public.admin_task_overview_v2(text) to service_role;",
  );
  expect(sql).not.toContain("create or replace function public.admin_task_overview(p_role");
});

test("each preview branch has an explicit role gate and a bounded sample", () => {
  for (const task of [
    "adoption_unassigned",
    "followup_overdue",
    "volunteer_pending",
    "animal_missing_photo",
    "payment_pending",
    "delivery_attention",
    "sponsorship_proof_pending",
    "sponsorship_followup",
    "content_drafts",
    "content_expired",
    "media_failed",
  ]) {
    expect(sql).toContain(task);
  }
  expect((sql.match(/p_role in \('admin', 'staff'\)/g) ?? []).length).toBeGreaterThanOrEqual(4);
  expect((sql.match(/p_role in \('admin', 'treasurer'\)/g) ?? []).length).toBeGreaterThanOrEqual(4);
  expect((sql.match(/p_role = 'admin'/g) ?? []).length).toBeGreaterThanOrEqual(4);
  expect((sql.match(/limit 2/g) ?? []).length).toBeGreaterThanOrEqual(10);
  expect(sql).not.toContain("q=private");
});

test("the v2 release manifest matches Postgres canonical return spelling", async () => {
  const requirement = releaseManifest.filter(
    (item) => item.kind === "function" && item.name === "admin_task_overview_v2",
  );
  expect(requirement).toHaveLength(1);
  const report = await checkReleaseSchema(
    {
      async load() {
        return {
          tables: [],
          functions: [
            {
              schema: "public",
              name: "admin_task_overview_v2",
              arguments: "p_role text",
              returns:
                "TABLE(task_key text, item_count bigint, oldest_at timestamp with time zone, previews jsonb)",
              executeRoles: ["service_role"],
            },
          ],
          migrationVersions: [],
        };
      },
    },
    requirement,
  );
  expect(report.state).toBe("compatible");
});
