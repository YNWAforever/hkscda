import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { extractFunctionBody } from "../operations/sqlFunctionBody";

/**
 * A case can hold a declined match beside a new approved one for the same animal (20261030103500
 * keeps one ACTIVE match per case and animal, not one match ever). The joint branch of
 * finalize_successful_adoption (20261122151000) read each animal's match by case and animal only,
 * so SELECT INTO could take the declined row and refuse a correctly approved pair. The fix
 * redefines the function to read the animal's one active match; this test pins that redefinition
 * to the 20261122151000 body plus the filter, and checks no later migration drops it.
 */
const NAME = "public.finalize_successful_adoption";
const MIGRATIONS = "supabase/migrations";
const OLD = readFileSync(`${MIGRATIONS}/20261122151000_joint_adoption_finalize.sql`, "utf8");
const FIX_FILE = "20261125131700_joint_finalize_reads_active_match.sql";
const NEW = readFileSync(`${MIGRATIONS}/${FIX_FILE}`, "utf8");

const JOINT_READ = `      where animal_match.adoption_case_id = p_adoption_case_id
        and animal_match.animal_id = v_animal_id`;
const ACTIVE_FILTER = `
        and animal_match.is_active_match`;

const squash = (text: string) => text.replace(/\s+/g, " ").trim();

describe("joint finalisation reads each animal's active match", () => {
  test("the body adds only the active-match filter to the 20261122151000 joint read", () => {
    const previous = extractFunctionBody(OLD, NAME);
    const next = extractFunctionBody(NEW, NAME);
    expect(next).toContain(JOINT_READ + ACTIVE_FILTER + ";");
    expect(squash(next.replace(ACTIVE_FILTER, ""))).toBe(squash(previous));
  });

  test("the single-match read still selects by the given match id", () => {
    const next = extractFunctionBody(NEW, NAME);
    expect(next).toContain(
      "where animal_match.id = p_match_id and animal_match.adoption_case_id = p_adoption_case_id",
    );
  });

  test("no later migration redefines the function", () => {
    const later = readdirSync(MIGRATIONS)
      .filter((file) => file.endsWith(".sql") && file > FIX_FILE)
      .filter((file) =>
        readFileSync(`${MIGRATIONS}/${file}`, "utf8").includes(
          "create or replace function public.finalize_successful_adoption(",
        ),
      );
    expect(later).toEqual(["20261129130000_returned_adoption_releases_case.sql"]);
  });

  test("execution stays limited to service_role", () => {
    expect(NEW).toContain(
      "revoke execute on function public.finalize_successful_adoption(uuid, uuid, uuid, text, integer, date, date, uuid)\n  from public, anon, authenticated;",
    );
    expect(NEW).toContain(
      "grant execute on function public.finalize_successful_adoption(uuid, uuid, uuid, text, integer, date, date, uuid)\n  to service_role;",
    );
  });
});
