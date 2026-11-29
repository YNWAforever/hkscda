import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { extractFunctionBody, normaliseSql } from "../operations/sqlFunctionBody";

/**
 * Product rule (2026-11-25): a case keeps its original `closed_at`. change_adoption_case_status
 * (20261030101000) set closed_at to the new close time on every move to a closing status, so
 * closed -> rejected reset it to now. 20261125172000 redefines the function with only the
 * closed_at expression changed: an open -> closing move sets it, closing -> closing keeps it, and
 * a reopen still clears it. This test pins that redefinition to the 20261030101000 body.
 */
const NAME = "public.change_adoption_case_status";
const MIGRATIONS = "supabase/migrations";
const OLD = readFileSync(`${MIGRATIONS}/20261030101000_resolve_adoption_intake_items.sql`, "utf8");
const FIX_FILE = "20261125172000_case_keeps_original_closed_at.sql";
const NEW = readFileSync(`${MIGRATIONS}/${FIX_FILE}`, "utf8");

const OLD_CLOSED_AT = `      closed_at = case
        when v_status.is_closing then coalesce(p_closed_at, clock_timestamp())
        else null
      end`;
const NEW_CLOSED_AT = `      closed_at = case
        -- A case keeps its first close time: moving between closing statuses (closed to
        -- rejected) leaves closed_at alone; only an open-to-closing move sets it.
        when v_status.is_closing and coalesce(v_current.is_closing, false)
          then coalesce(v_case.closed_at, p_closed_at, clock_timestamp())
        when v_status.is_closing then coalesce(p_closed_at, clock_timestamp())
        else null
      end`;

const squash = (text: string) => text.replace(/\s+/g, " ").trim();

describe("a case keeps its original closed_at", () => {
  test("the body changes only the closed_at expression of the 20261030101000 body", () => {
    const next = extractFunctionBody(NEW, NAME);
    expect(next).toContain(NEW_CLOSED_AT);
    expect(squash(next.replace(NEW_CLOSED_AT, OLD_CLOSED_AT))).toBe(
      squash(extractFunctionBody(OLD, NAME)),
    );
  });

  test("the previous status is read from the locked case before the update", () => {
    const body = normaliseSql(extractFunctionBody(NEW, NAME));
    const lock = body.indexOf("from public.adoption_case where id = p_case_id for update");
    const current = body.indexOf("select * into v_current from public.coordinator_status");
    const update = body.indexOf("update public.adoption_case set status_id = p_status_id");
    expect(lock).toBeGreaterThan(-1);
    expect(current).toBeGreaterThan(lock);
    expect(update).toBeGreaterThan(current);
  });

  test("a reopen still clears closed_at and still needs a reason", () => {
    const body = normaliseSql(extractFunctionBody(NEW, NAME));
    expect(body).toContain(
      "when v_status.is_closing then coalesce(p_closed_at, clock_timestamp()) else null end",
    );
    expect(body).toContain("raise exception 'reason_required'");
  });

  test("no later migration redefines the function", () => {
    const later = readdirSync(MIGRATIONS)
      .filter((file) => file.endsWith(".sql") && file > FIX_FILE)
      .filter((file) =>
        readFileSync(`${MIGRATIONS}/${file}`, "utf8").includes(
          "create or replace function public.change_adoption_case_status(",
        ),
      );
    expect(later).toEqual(["20261129130000_returned_adoption_releases_case.sql"]);
  });

  test("execution stays limited to service_role", () => {
    expect(NEW).toContain(
      "revoke all on function public.change_adoption_case_status(uuid,uuid,uuid,text,timestamptz)\n  from public, anon, authenticated;",
    );
    expect(NEW).toContain(
      "grant execute on function public.change_adoption_case_status(uuid,uuid,uuid,text,timestamptz)\n  to service_role;",
    );
  });
});
