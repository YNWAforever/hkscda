import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { extractFunctionBody, normaliseSql } from "../../operations/sqlFunctionBody";
import { releaseManifest } from "../../operations/releaseManifest";

/**
 * Applying a file inserted the batch, then the rows, as two requests. A failed row insert
 * left a batch with nothing to resume, and the file hash stayed unique, so the same file
 * was refused as duplicate_file. 20261129120000 writes both in one function.
 */
const NAME = "public.insert_donation_import_batch_with_rows";
const MIGRATIONS = "supabase/migrations";
const FILE = "20261129120000_donation_import_batch_rows_atomic.sql";
const SQL = readFileSync(`${MIGRATIONS}/${FILE}`, "utf8");
const SIGNATURE = "(text, text, text, numeric, uuid, jsonb)";

describe("donation import batch and rows commit together", () => {
  const body = () => normaliseSql(extractFunctionBody(SQL, NAME));

  test("inserts the batch, then its rows, and returns both", () => {
    const b = body();
    const batch = b.indexOf("insert into public.donation_import_batch");
    const rows = b.indexOf("insert into public.donation_import_row");
    const returned = b.indexOf("jsonb_build_object('batchid', v_batch_id, 'rows', v_rows)");
    expect(batch).toBeGreaterThan(-1);
    expect(rows).toBeGreaterThan(batch);
    expect(returned).toBeGreaterThan(rows);
  });

  test("does not catch a row failure, so the batch rolls back with it", () => {
    expect(body()).not.toContain("exception when");
  });

  test("requires an active treasurer or admin before writing", () => {
    const b = body();
    const check = b.indexOf("a.role in ('treasurer', 'admin')");
    const write = b.indexOf("insert into public.donation_import_batch");
    expect(check).toBeGreaterThan(-1);
    expect(write).toBeGreaterThan(check);
    expect(b).toContain("raise exception 'import_admin_required'");
  });

  test("is security definer with an empty search_path and service_role only", () => {
    expect(SQL).toContain("security definer\nset search_path = ''");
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
        name: "insert_donation_import_batch_with_rows",
        returns: "jsonb",
        executeRoles: ["service_role"],
      }),
    );
  });
});
