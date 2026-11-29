import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { extractFunctionBody } from "../operations/sqlFunctionBody";

/**
 * 20261129130000 lets a fully returned case change status and pass the finalise guard, but a
 * new placement on that case still cannot be stored: the case/animal uniques count returned
 * rows, and the approved match stays active. 20261129130100 limits those uniques to unreturned
 * rows and declines that animal's active match when the placement is returned. A case number
 * stays unique, including after a return, so the new placement needs its own number.
 */
const MIGRATIONS = "supabase/migrations";
const FIX_FILE = "20261129130100_returned_placement_can_be_replaced.sql";
const PREVIOUS = "20261030104000_record_adoption_returns.sql";
const NAME = "public.record_adoption_return_with_audit";
const squash = (text: string) => text.replace(/\s+/g, " ").trim();

const RELEASE = `
  select id into v_declined_match_status
  from public.coordinator_status
  where category = 'match' and key = 'declined' and is_active
  for share;
  if not found then
    raise exception 'Declined match status required' using errcode = '23514';
  end if;

  update public.animal_match
  set
    is_approved = false,
    status_id = v_declined_match_status,
    updated_by = p_actor
  where adoption_case_id = v_adoption.adoption_case_id
    and animal_id = v_adoption.animal_id
    and is_active_match;`;

const DECLARATION = `
  v_declined_match_status uuid;`;

function latestUniqueIndex(name: string): string {
  let found = "";
  for (const file of readdirSync(MIGRATIONS)
    .filter((entry) => entry.endsWith(".sql"))
    .sort()) {
    const match = readFileSync(`${MIGRATIONS}/${file}`, "utf8").match(
      new RegExp(`create unique index(?: if not exists)? ${name}[\\s\\S]*?;`, "i"),
    );
    if (match) found = match[0];
  }
  return squash(found);
}

describe("a returned placement can be replaced on the same case", () => {
  const sql = readFileSync(`${MIGRATIONS}/${FIX_FILE}`, "utf8");

  test("the return declines only that animal's active match", () => {
    const previous = extractFunctionBody(readFileSync(`${MIGRATIONS}/${PREVIOUS}`, "utf8"), NAME);
    const next = extractFunctionBody(sql, NAME);
    expect(next).toContain(RELEASE);
    expect(next).toContain(DECLARATION);
    expect(squash(next.replace(RELEASE, "").replace(DECLARATION, ""))).toBe(squash(previous));
  });

  test("the case and animal uniques ignore a returned row", () => {
    expect(latestUniqueIndex("successful_adoption_case_animal_key")).toContain(
      "where returned_at is null",
    );
    expect(latestUniqueIndex("successful_adoption_single_case_key")).toContain(
      "where joint_position is null and returned_at is null",
    );
    expect(latestUniqueIndex("successful_adoption_joint_case_key")).toContain(
      "where joint_position is not null and returned_at is null",
    );
  });

  test("a case number stays unique after the placement is returned", () => {
    const index = latestUniqueIndex("successful_adoption_case_number_key");
    expect(index).toContain("where joint_position is distinct from 2");
    expect(index).not.toContain("returned_at");
  });
});
