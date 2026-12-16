import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { extractFunctionBody, normaliseSql } from "../operations/sqlFunctionBody";
import { releaseManifest } from "../operations/releaseManifest";
import { MANUAL_PROVIDERS } from "./adminPayments";

/**
 * The payments summary moved from summarizePayments() over every row into
 * public.admin_payment_summary. This pins the SQL to the same three rules, so the figures on the
 * page do not change meaning. The SQL was not executed here (no local database); these checks
 * are static.
 */
const NAME = "public.admin_payment_summary";
const SQL = readFileSync(
  "supabase/migrations/20261125150000_admin_payment_summary_rpc.sql",
  "utf8",
);
const RANGE_SQL = readFileSync(
  "supabase/migrations/20261215120000_admin_payment_summary_created_range.sql",
  "utf8",
);
const PERFORMANCE_SQL = readFileSync(
  "supabase/migrations/20261216120000_admin_payment_read_performance.sql",
  "utf8",
);
const body = normaliseSql(extractFunctionBody(SQL, NAME));
const sql = normaliseSql(SQL);

describe("admin_payment_summary", () => {
  test("is a read-only security definer with a pinned empty search_path", () => {
    expect(sql).toMatch(
      /create or replace function public\.admin_payment_summary\( p_actor uuid, p_status text default 'all', p_provider text default 'all', p_payment_ids uuid\[\] default null \) returns jsonb language plpgsql stable security definer set search_path = ''/,
    );
    for (const write of ["insert into", "update public.", "delete from"]) {
      expect(body).not.toContain(write);
    }
  });

  test("only service_role may execute it", () => {
    expect(sql).toContain(
      "revoke all on function public.admin_payment_summary(uuid, text, text, uuid[]) from public, anon, authenticated, service_role;",
    );
    expect(sql).toContain(
      "grant execute on function public.admin_payment_summary(uuid, text, text, uuid[]) to service_role;",
    );
    expect(sql).not.toMatch(/grant execute[^;]*admin_payment_summary[^;]*\b(anon|authenticated)\b/);
  });

  test("re-checks the actor against the roles the payments route admits", () => {
    expect(body).toContain("a.auth_user_id = p_actor");
    expect(body).toContain("a.status = 'active'");
    expect(body).toContain("a.role in ('staff', 'treasurer', 'admin')");
    expect(body).toContain("errcode = '42501'");
  });

  test("applies the list filters and the resolved search ids", () => {
    expect(body).toContain("(p_status is null or p_status = 'all' or p.status = p_status)");
    expect(body).toContain("(p_provider is null or p_provider = 'all' or p.provider = p_provider)");
    expect(body).toContain("(p_payment_ids is null or p.id = any(p_payment_ids))");
  });

  test("awaitingReconcile counts pending payments from the manual providers", () => {
    const providers = MANUAL_PROVIDERS.map((provider) => `'${provider}'`).join(", ");
    expect(body).toContain(`f.status = 'pending' and f.provider in (${providers})`);
  });

  test("awaitingReceipt counts distinct eligible donations without an issued receipt", () => {
    expect(body).toContain("select distinct f.donation_id");
    expect(body).toContain("f.donation_status = 'succeeded'");
    expect(body).toContain("and f.receipt_requested");
    // isReceiptEligible on the payment's amount net of its own partial refund.
    expect(body).toContain("coalesce(p.refunded_cents, 0) as refunded_cents");
    expect(body).toContain("f.amount_cents - f.refunded_cents > 0");
    // Only an issued receipt settles a donation; a void one leaves it awaiting.
    expect(body).toContain("where r.status = 'issued'");
    expect(body).toContain(
      "not exists (select 1 from issued i where i.donation_id = c.donation_id)",
    );
  });

  test("confirmedAmountCents sums succeeded payments net of refunds", () => {
    expect(body).toContain(
      "(select coalesce(pg_catalog.sum(f.amount_cents - f.refunded_cents), 0)::bigint from filtered f where f.status = 'succeeded')",
    );
  });

  test("returns the three keys the payments page reads", () => {
    for (const key of ["awaitingReconcile", "awaitingReceipt", "confirmedAmountCents"]) {
      expect(extractFunctionBody(SQL, NAME)).toContain(`'${key}'`);
    }
  });

  test("is declared in the release manifest", () => {
    expect(releaseManifest).toContainEqual(
      expect.objectContaining({
        kind: "function",
        schema: "public",
        name: "admin_payment_summary",
        arguments:
          "p_actor uuid, p_status text, p_provider text, p_payment_ids uuid[], p_created_from timestamptz, p_created_before timestamptz",
        returns: "jsonb",
        executeRoles: ["service_role"],
      }),
    );
  });

  test("extends the summary with the list's created-at date range", () => {
    const rangeBody = normaliseSql(extractFunctionBody(RANGE_SQL, "public.admin_payment_summary"));
    expect(normaliseSql(RANGE_SQL)).toContain(
      "p_created_from timestamptz default null, p_created_before timestamptz default null",
    );
    expect(rangeBody).toContain("(p_created_from is null or p.created_at >= p_created_from)");
    expect(rangeBody).toContain("(p_created_before is null or p.created_at < p_created_before)");
    expect(normaliseSql(RANGE_SQL)).toContain(
      "revoke all on function public.admin_payment_summary(uuid, text, text, uuid[], timestamptz, timestamptz) from public, anon, authenticated, service_role;",
    );
    expect(normaliseSql(RANGE_SQL)).toContain(
      "grant execute on function public.admin_payment_summary(uuid, text, text, uuid[], timestamptz, timestamptz) to service_role;",
    );
  });

  test("uses a set-based issued-receipt join instead of a quadratic array overlap", () => {
    const performanceBody = normaliseSql(extractFunctionBody(PERFORMANCE_SQL, NAME));
    expect(performanceBody).toContain(
      "cross join lateral pg_catalog.unnest(r.donation_ids) as u(donation_id)",
    );
    expect(performanceBody).not.toContain("array_agg(c.donation_id)");
    expect(performanceBody).toContain("where r.status = 'issued'");
    expect(performanceBody).toContain(
      "not exists (select 1 from issued i where i.donation_id = c.donation_id)",
    );
    expect(performanceBody).toContain("a.status = 'active'");
    expect(performanceBody).toContain("a.role in ('staff', 'treasurer', 'admin')");
    expect(performanceBody).toContain(
      "(p_status is null or p_status = 'all' or p.status = p_status)",
    );
    expect(performanceBody).toContain(
      "(p_provider is null or p_provider = 'all' or p.provider = p_provider)",
    );
    expect(performanceBody).toContain("(p_payment_ids is null or p.id = any(p_payment_ids))");
    expect(performanceBody).toContain("(p_created_from is null or p.created_at >= p_created_from)");
    expect(performanceBody).toContain(
      "(p_created_before is null or p.created_at < p_created_before)",
    );
    for (const key of ["awaitingReconcile", "awaitingReceipt", "confirmedAmountCents"]) {
      expect(extractFunctionBody(PERFORMANCE_SQL, NAME)).toContain(`'${key}'`);
    }
  });

  test("adds the admin list and receipt overlap indexes and keeps the RPC service-role only", () => {
    for (const index of [
      "payment_admin_created_idx",
      "payment_admin_status_created_idx",
      "payment_admin_provider_created_idx",
      "receipt_donation_ids_gin_idx",
    ]) {
      expect(PERFORMANCE_SQL).toContain(`create index if not exists ${index}`);
    }
    expect(PERFORMANCE_SQL).toContain("using gin (donation_ids)");
    expect(normaliseSql(PERFORMANCE_SQL)).toContain(
      "revoke all on function public.admin_payment_summary(uuid, text, text, uuid[], timestamptz, timestamptz) from public, anon, authenticated, service_role;",
    );
    expect(normaliseSql(PERFORMANCE_SQL)).toContain(
      "grant execute on function public.admin_payment_summary(uuid, text, text, uuid[], timestamptz, timestamptz) to service_role;",
    );
  });
});
