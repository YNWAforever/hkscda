import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { extractFunctionBody, normaliseSql } from "../../operations/sqlFunctionBody";

/**
 * Two files with overlapping rows, applied at the same moment, could each import the same
 * donation: record_imported_donation_with_audit locked only its own import row and never
 * re-checked the fingerprint. 20261125150100 redefines it as the 20261122210000 body plus a
 * fingerprint advisory lock and re-check. Static checks only: no local database ran this SQL.
 */
const NAME = "public.record_imported_donation_with_audit";
const MIGRATIONS = "supabase/migrations";
const OLD = readFileSync(`${MIGRATIONS}/20261122210000_external_donation_import.sql`, "utf8");
const FIX_FILE = "20261125150100_import_row_fingerprint_lock.sql";
const NEW = readFileSync(`${MIGRATIONS}/${FIX_FILE}`, "utf8");

const ADDITION = `
  -- Two different files can carry the same donation (an Alipay row often has no provider_ref,
  -- so the payment's unique (provider, provider_ref) index cannot catch it). Serialise every
  -- import of one fingerprint, then refuse the row when another import row with that
  -- fingerprint has already been imported. The waiter re-reads after the holder commits.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('donation_import_fingerprint:' || v_row.fingerprint)
  );
  perform 1
  from public.donation_import_row other
  where other.fingerprint = v_row.fingerprint
    and other.status = 'imported'
    and other.id <> v_row.id;
  if found then
    raise exception 'import_duplicate_row' using errcode = '23505';
  end if;
`;

describe("record_imported_donation_with_audit serialises on the row fingerprint", () => {
  const next = extractFunctionBody(NEW, NAME);

  test("the body is the 20261122210000 body plus only the lock and re-check", () => {
    expect(next).toContain(ADDITION);
    expect(next.replace(ADDITION, "")).toBe(extractFunctionBody(OLD, NAME));
  });

  test("the lock is taken after the row lock and status checks, before any write", () => {
    const body = normaliseSql(next);
    const rowLock = body.indexOf("from public.donation_import_row where id = p_row_id for update");
    const notRetryable = body.indexOf("'import_row_not_retryable'");
    const advisory = body.indexOf("pg_catalog.pg_advisory_xact_lock(");
    const recheck = body.indexOf("other.status = 'imported'");
    const firstWrite = body.indexOf("insert into public.supporter");
    expect(rowLock).toBeGreaterThan(-1);
    expect(notRetryable).toBeGreaterThan(rowLock);
    expect(advisory).toBeGreaterThan(notRetryable);
    expect(recheck).toBeGreaterThan(advisory);
    expect(firstWrite).toBeGreaterThan(recheck);
    // A transaction-scoped lock: released at commit or rollback, never leaked across calls.
    expect(body).not.toContain("pg_advisory_lock(");
  });

  test("keeps the signature, definer rights, pinned search_path and service-role-only grant", () => {
    const sql = normaliseSql(NEW);
    expect(sql).toContain(
      "create or replace function public.record_imported_donation_with_audit( p_row_id uuid, p_actor uuid ) returns jsonb language plpgsql security definer set search_path = ''",
    );
    expect(sql).toContain(
      "revoke all on function public.record_imported_donation_with_audit(uuid, uuid) from public, anon, authenticated;",
    );
    expect(sql).toContain(
      "grant execute on function public.record_imported_donation_with_audit(uuid, uuid) to service_role;",
    );
  });

  test("the app maps the refusal to the duplicate_row outcome", () => {
    const apply = readFileSync("src/lib/donations/imports/apply.server.ts", "utf8");
    expect(apply).toContain('import_duplicate_row: "duplicate_row"');
  });

  test("no later migration redefines the function", () => {
    const later = readdirSync(MIGRATIONS)
      .filter((file) => file.endsWith(".sql") && file > FIX_FILE)
      .filter((file) =>
        readFileSync(`${MIGRATIONS}/${file}`, "utf8").includes(
          "function public.record_imported_donation_with_audit(",
        ),
      );
    expect(later).toEqual([]);
  });
});
