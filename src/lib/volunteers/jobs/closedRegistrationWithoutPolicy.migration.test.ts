import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { extractFunctionBody, normaliseSql } from "../../operations/sqlFunctionBody";
import { releaseManifest } from "../../operations/releaseManifest";

/**
 * After an activity with no booking policy has started, volunteer_enforce_registration_policy
 * returns the new row, and set_volunteer_registration_status_with_audit does not read
 * registrations_closed_at. Staff could approve a waitlisted registration by hand after close.
 * 20261129120100 refuses that transition without redefining the pinned status RPC.
 */
const NAME = "public.volunteer_refuse_closed_registration_without_policy";
const MIGRATIONS = "supabase/migrations";
const FILE = "20261129120100_refuse_closed_registration_without_policy.sql";
const SQL = readFileSync(`${MIGRATIONS}/${FILE}`, "utf8");

describe("closed registration without a booking policy cannot be hand-approved", () => {
  const body = () => normaliseSql(extractFunctionBody(SQL, NAME));

  test("refuses a closed activity that has no policy, and leaves a bound policy to the existing trigger", () => {
    const b = body();
    const bound = b.indexOf("if v_activity.policy_version_id is not null then return new");
    const closed = b.indexOf(
      "if v_activity.registrations_closed_at is not null and v_activity.registrations_closed_at <= clock_timestamp() then raise exception 'volunteer_policy_denied:%', 'registration_closed'",
    );
    expect(bound).toBeGreaterThan(-1);
    expect(closed).toBeGreaterThan(bound);
    expect(b).toContain("errcode = '22023'");
  });

  test("still allows a note or a cancellation on a closed activity", () => {
    const b = body();
    expect(b).toContain("new.status is not distinct from old.status");
    expect(b).toContain(
      "if new.status not in ('pending', 'approved', 'waitlisted') then return new",
    );
  });

  test("does not redefine the pinned status RPC", () => {
    expect(SQL).not.toMatch(
      /create\s+(or\s+replace\s+)?function\s+public\.set_volunteer_registration_status_with_audit/i,
    );
  });

  test("the trigger name sorts before volunteer_registration_policy, so it runs first", () => {
    expect(SQL).toContain(
      "create trigger volunteer_registration_closed_without_policy\n  before insert or update on public.volunteer_registration",
    );
    expect("volunteer_registration_closed_without_policy" < "volunteer_registration_policy").toBe(
      true,
    );
  });

  test("is security definer with the house search_path and service_role only", () => {
    expect(SQL).toContain("security definer\nset search_path = public, pg_temp");
    expect(SQL).toContain(
      `revoke all on function ${NAME}()\n  from public, anon, authenticated, service_role;`,
    );
    expect(SQL).toContain(`grant execute on function ${NAME}()\n  to service_role;`);
  });

  test("no later migration redefines the function", () => {
    const later = readdirSync(MIGRATIONS)
      .filter((file) => file.endsWith(".sql") && file > FILE)
      .filter((file) =>
        readFileSync(`${MIGRATIONS}/${file}`, "utf8").includes(`function ${NAME}(`),
      );
    expect(later).toEqual([]);
  });

  test("is declared in the release manifest", () => {
    expect(releaseManifest).toContainEqual(
      expect.objectContaining({
        kind: "function",
        schema: "public",
        name: "volunteer_refuse_closed_registration_without_policy",
        returns: "trigger",
        executeRoles: ["service_role"],
      }),
    );
  });
});
