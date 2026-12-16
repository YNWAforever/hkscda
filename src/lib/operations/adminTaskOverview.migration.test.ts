import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { releaseManifest } from "./releaseManifest";
import { checkReleaseSchema } from "./releaseSchema";

const sql = readFileSync("supabase/migrations/20261216090000_admin_task_overview.sql", "utf8");

test("admin_task_overview is a stable service-role-only security definer with a pinned search_path", () => {
  expect(sql).toContain("create or replace function public.admin_task_overview(p_role text)");
  expect(sql).toContain("returns table (task_key text, item_count bigint, oldest_at timestamptz)");
  expect(sql).toContain("stable");
  expect(sql).toContain("security definer");
  expect(sql).toContain("set search_path = public, pg_temp");
  expect(sql).toContain("revoke all on function public.admin_task_overview(text)");
  expect(sql).toMatch(
    /revoke all on function public\.admin_task_overview\(text\)\s+from public, anon, authenticated, service_role;/,
  );
  expect(sql).toContain(
    "grant execute on function public.admin_task_overview(text) to service_role;",
  );
});

test("task overview indexes cover each exact-count filter without duplicating existing delivery coverage", () => {
  for (const index of [
    "content_item_drafts_created_idx",
    "content_item_live_expiry_idx",
    "payment_pending_created_idx",
    "sponsorship_payment_proof_pending_created_idx",
    "sponsorship_pledge_followup_created_idx",
    "animal_publication_media_failed_created_idx",
    "content_public_asset_failed_created_idx",
    "animals_missing_photo_created_idx",
    "adoption_case_unassigned_created_idx",
  ]) {
    expect(sql).toContain(`create index if not exists ${index}`);
  }
  // 20260928 added donation_delivery_failed_queue_idx for this same predicate.
  expect(sql).not.toContain("donation_delivery_attention_created_idx");
});

test("the release manifest return type matches Postgres's canonical table-return spelling", async () => {
  const requirement = releaseManifest.filter(
    (item) => item.kind === "function" && item.name === "admin_task_overview",
  );
  const report = await checkReleaseSchema(
    {
      async load() {
        return {
          tables: [],
          functions: [
            {
              schema: "public",
              name: "admin_task_overview",
              arguments: "p_role text",
              returns:
                "TABLE(task_key text, item_count bigint, oldest_at timestamp with time zone)",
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
