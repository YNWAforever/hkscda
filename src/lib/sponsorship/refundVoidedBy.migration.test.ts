import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { extractFunctionBody, normaliseSql } from "../operations/sqlFunctionBody";

/**
 * record_sponsorship_refund (20260913081521) wrote receipt.voided_by = admin_user.id, while every
 * other void path (void_receipt_with_audit) stores the actor's auth user id. The fix redefines
 * the function with only that assignment changed and backfills the rows the old body wrote.
 */
const NAME = "public.record_sponsorship_refund";
const MIGRATIONS = "supabase/migrations";
const OLD = readFileSync(`${MIGRATIONS}/20260913081521_sponsorship_partial_refunds.sql`, "utf8");
const FIX_FILE = "20261125160000_sponsorship_refund_voided_by_auth_user.sql";
const NEW = readFileSync(`${MIGRATIONS}/${FIX_FILE}`, "utf8");
const SIGNATURE =
  "public.record_sponsorship_refund(uuid,uuid,bigint,integer,uuid,integer,text,text)";

describe("sponsorship refund voids receipts with the auth user id", () => {
  test("the body is the 20260913081521 body with only voided_by changed to p_actor", () => {
    const previous = extractFunctionBody(OLD, NAME);
    const next = extractFunctionBody(NEW, NAME);
    expect(previous).toContain("voided_by=v_actor");
    expect(next).not.toContain("voided_by=v_actor");
    expect(next).toContain("voided_by=p_actor");
    expect(next).toBe(previous.replace("voided_by=v_actor", "voided_by=p_actor"));
  });

  test("the redefinition keeps the security-definer header, pinned search_path and grants", () => {
    expect(NEW).toContain(
      "create or replace function public.record_sponsorship_refund(p_actor uuid,p_proof uuid,p_expected_revision bigint,p_expected_refunded integer,p_key uuid,p_amount integer,p_reference text,p_reason text)",
    );
    expect(NEW).toContain(
      "returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$",
    );
    expect(NEW).toContain(`revoke all on function ${SIGNATURE} from public,anon,authenticated;`);
    expect(NEW).toContain(`grant execute on function ${SIGNATURE} to service_role;`);
  });

  test("the backfill maps only sponsorship-refund voids from admin_user.id to auth_user_id", () => {
    const sql = normaliseSql(NEW.slice(NEW.indexOf("update public.receipt r")));
    expect(sql).toContain("set voided_by = a.auth_user_id from public.admin_user a");
    expect(sql).toContain("r.status = 'void'");
    expect(sql).toContain("r.voided_by = a.id");
    expect(sql).toContain("not exists (select 1 from auth.users u where u.id = r.voided_by)");
    expect(sql).toContain("join public.sponsorship_refund sr on sr.payment_id = s.payment_id");
    expect(sql).toContain("where s.donation_id = any(r.donation_ids)");
  });

  test("no later migration redefines the function", () => {
    const later = readdirSync(MIGRATIONS)
      .filter((file) => file.endsWith(".sql") && file > FIX_FILE)
      .filter((file) =>
        /create\s+(or\s+replace\s+)?function\s+public\.record_sponsorship_refund\s*\(/i.test(
          readFileSync(`${MIGRATIONS}/${file}`, "utf8"),
        ),
      );
    expect(later).toEqual([]);
  });
});
