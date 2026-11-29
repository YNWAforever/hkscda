import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { extractFunctionBody } from "../operations/sqlFunctionBody";

/**
 * A returned placement is not a current adoption (the same rule as the public counts).
 * The case-level guards still treated any successful_adoption row as final, so after every
 * placement was returned the case could not change status, take a new match, or be finalised
 * again. 20261129130000 adds `returned_at is null` to those three checks and nothing else.
 */
const MIGRATIONS = "supabase/migrations";
const FIX_FILE = "20261129130000_returned_adoption_releases_case.sql";
const ADDED = " and returned_at is null";
const squash = (text: string) => text.replace(/\s+/g, " ").trim();

const guards: Array<{ name: string; previousFile: string; needle: string }> = [
  {
    name: "public.change_adoption_case_status",
    previousFile: "20261125172000_case_keeps_original_closed_at.sql",
    needle: "select 1 from public.successful_adoption where adoption_case_id = p_case_id",
  },
  {
    name: "public.finalize_successful_adoption",
    previousFile: "20261125131700_joint_finalize_reads_active_match.sql",
    needle: "select 1 from public.successful_adoption where adoption_case_id = p_adoption_case_id",
  },
  {
    name: "public.mutate_adoption_coordinator_with_audit",
    previousFile: "20261125170000_match_create_refuses_archived_animal.sql",
    needle: "where adoption_case_id = match_case.id",
  },
];

describe("a returned adoption does not keep the case finalised", () => {
  const sql = readFileSync(`${MIGRATIONS}/${FIX_FILE}`, "utf8");

  for (const guard of guards) {
    test(`${guard.name} adds only the unreturned filter`, () => {
      const previous = extractFunctionBody(
        readFileSync(`${MIGRATIONS}/${guard.previousFile}`, "utf8"),
        guard.name,
      );
      const next = extractFunctionBody(sql, guard.name);
      expect(next).toContain(guard.needle + ADDED);
      expect(squash(next.split(guard.needle + ADDED).join(guard.needle))).toBe(squash(previous));
    });
  }

  test("no later migration redefines the three functions", () => {
    const names = guards.map((guard) => `function ${guard.name}(`);
    const later = readdirSync(MIGRATIONS)
      .filter((file) => file.endsWith(".sql") && file > FIX_FILE)
      .filter((file) => {
        const text = readFileSync(`${MIGRATIONS}/${file}`, "utf8");
        return names.some((name) => text.includes(name));
      });
    expect(later).toEqual([]);
  });
});
