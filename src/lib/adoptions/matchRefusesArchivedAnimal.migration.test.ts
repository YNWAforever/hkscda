import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { extractFunctionBody } from "../operations/sqlFunctionBody";

/**
 * Product rule (2026-11-25): a retired (archived) animal cannot be matched for adoption. An
 * archived animal keeps its last status, so the animal_match create branch of
 * mutate_adoption_coordinator_with_audit (20261109102000), which only checked for available or
 * fostered, still matched it. The fix redefines the RPC to read `retired_at` with the status and
 * refuse an archived animal; this test pins that redefinition to the 20261109102000 body plus
 * the new read and refusal.
 */
const NAME = "public.mutate_adoption_coordinator_with_audit";
const MIGRATIONS = "supabase/migrations";
const OLD = readFileSync(
  `${MIGRATIONS}/20261109102000_adoption_system_status_flags_immutable.sql`,
  "utf8",
);
const FIX_FILE = "20261125170000_match_create_refuses_archived_animal.sql";
const NEW = readFileSync(`${MIGRATIONS}/${FIX_FILE}`, "utf8");

const OLD_READ = `    select status into match_animal_status from public.animals
    where id = (p_payload->>'animal_id')::uuid
    for share;`;
const NEW_READ = `    select status, retired_at into match_animal_status, match_animal_retired_at
    from public.animals
    where id = (p_payload->>'animal_id')::uuid
    for share;`;
const DECLARATION = `
  match_animal_retired_at timestamptz;`;
const REFUSAL = `
    -- An archived (retired) animal keeps its last status, so the status check alone let it
    -- through. Archived animals cannot be matched.
    if match_animal_retired_at is not null then
      raise exception 'Archived animal cannot be matched';
    end if;`;

const squash = (text: string) => text.replace(/\s+/g, " ").trim();

describe("match creation refuses an archived animal", () => {
  test("the body changes only the animal read and adds the refusal to the 20261109102000 body", () => {
    const next = extractFunctionBody(NEW, NAME);
    expect(next).toContain(NEW_READ);
    expect(next).toContain(REFUSAL);
    expect(next).toContain(DECLARATION);
    const restored = next.replace(REFUSAL, "").replace(DECLARATION, "").replace(NEW_READ, OLD_READ);
    expect(squash(restored)).toBe(squash(extractFunctionBody(OLD, NAME)));
  });

  test("the refusal runs after the not-found check and before the status check", () => {
    const next = extractFunctionBody(NEW, NAME);
    const notFound = next.indexOf("'Animal not found'");
    const archived = next.indexOf("'Archived animal cannot be matched'");
    const status = next.indexOf("'Animal is not available for matching'");
    expect(notFound).toBeGreaterThan(-1);
    expect(archived).toBeGreaterThan(notFound);
    expect(status).toBeGreaterThan(archived);
  });

  test("no later migration redefines the function", () => {
    const later = readdirSync(MIGRATIONS)
      .filter((file) => file.endsWith(".sql") && file > FIX_FILE)
      .filter((file) =>
        readFileSync(`${MIGRATIONS}/${file}`, "utf8").includes(
          "create or replace function public.mutate_adoption_coordinator_with_audit(",
        ),
      );
    expect(later).toEqual(["20261129130000_returned_adoption_releases_case.sql"]);
  });

  test("execution stays limited to service_role", () => {
    expect(NEW).toContain(
      "revoke all on function public.mutate_adoption_coordinator_with_audit(uuid, text, text, uuid, jsonb)\n  from public, anon, authenticated, service_role;",
    );
    expect(NEW).toContain(
      "grant execute on function public.mutate_adoption_coordinator_with_audit(uuid, text, text, uuid, jsonb)\n  to service_role;",
    );
  });
});
