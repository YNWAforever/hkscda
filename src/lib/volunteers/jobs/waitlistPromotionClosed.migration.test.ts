import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { extractFunctionBody, normaliseSql } from "../../operations/sqlFunctionBody";
import { releaseManifest } from "../../operations/releaseManifest";

/**
 * Product rule (2026-11-25): no waitlist promotion after registration closes. The hourly job
 * promoted through set_volunteer_registration_status_with_audit, which never looks at
 * `registrations_closed_at`, so a closed activity with no policy version still had its waitlist
 * promoted. 20261125171000 adds a promotion RPC that refuses a closed activity under the activity
 * lock and otherwise delegates to the unchanged status RPC.
 */
const NAME = "public.promote_waitlisted_volunteer_registration_with_audit";
const MIGRATIONS = "supabase/migrations";
const FILE = "20261125171000_no_waitlist_promotion_after_registration_close.sql";
const SQL = readFileSync(`${MIGRATIONS}/${FILE}`, "utf8");
const SIGNATURE = "(uuid, uuid, timestamptz, text)";

describe("waitlist promotion stops once registration has closed", () => {
  const body = () => normaliseSql(extractFunctionBody(SQL, NAME));

  test("takes the status RPC's locks in the same order before reading the close time", () => {
    const b = body();
    const domain = b.indexOf("hashtextextended('volunteer-domain', 0)");
    const activity = b.indexOf("hashtextextended(v_activity_id::text, 0)");
    const rowLock = b.search(/from public\.volunteer_activity where id = v_activity_id for update/);
    expect(domain).toBeGreaterThan(-1);
    expect(activity).toBeGreaterThan(domain);
    expect(rowLock).toBeGreaterThan(activity);
  });

  test("refuses a closed activity before delegating, using the database clock", () => {
    const b = body();
    const closed = b.indexOf(
      "if v_closed_at is not null and v_closed_at <= clock_timestamp() then return jsonb_build_object('kind', 'registration_closed')",
    );
    const delegate = b.indexOf("public.set_volunteer_registration_status_with_audit(");
    expect(closed).toBeGreaterThan(-1);
    expect(delegate).toBeGreaterThan(closed);
  });

  test("only promotes a registration that is still waitlisted, to approved", () => {
    const b = body();
    expect(b).toContain("v_status is distinct from 'waitlisted'");
    expect(b).toContain("p_status => 'approved'");
    expect(b).toContain("p_update_internal_notes => true");
  });

  test("does not redefine the pinned status RPC", () => {
    expect(SQL).not.toMatch(
      /create\s+(or\s+replace\s+)?function\s+public\.set_volunteer_registration_status_with_audit/i,
    );
  });

  test("is security definer with a pinned search_path and service_role only", () => {
    expect(SQL).toContain("security definer\nset search_path = public, pg_temp");
    expect(SQL).toContain(
      `revoke all on function ${NAME}${SIGNATURE}\n  from public, anon, authenticated, service_role;`,
    );
    expect(SQL).toContain(`grant execute on function ${NAME}${SIGNATURE}\n  to service_role;`);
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
        name: "promote_waitlisted_volunteer_registration_with_audit",
        returns: "jsonb",
        executeRoles: ["service_role"],
      }),
    );
  });
});
