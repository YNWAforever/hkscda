import { describe, expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";

import { searchAdminQuickNavRecords } from "./quickNavSearch.server";

type QueryCall = {
  table: string;
  select: string;
  or: string;
  is: string[];
  order: string[];
  limit: number | null;
};

function fakeClient(rows: Record<string, unknown[]>) {
  const calls: QueryCall[] = [];
  const client = {
    from(table: string) {
      const call: QueryCall = { table, select: "", or: "", is: [], order: [], limit: null };
      calls.push(call);
      const query = {
        select(columns: string) {
          call.select = columns;
          return query;
        },
        or(filter: string) {
          call.or = filter;
          return query;
        },
        is(column: string, value: unknown) {
          call.is.push(`${column}:${String(value)}`);
          return query;
        },
        order(column: string, options?: { ascending?: boolean }) {
          call.order.push(`${column}:${options?.ascending === false ? "desc" : "asc"}`);
          return query;
        },
        limit(count: number) {
          call.limit = count;
          return Promise.resolve({ data: rows[table] ?? [], error: null });
        },
      };
      return query;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const caseId = "11111111-1111-4111-8111-111111111111";
const animalId = "22222222-2222-4222-8222-222222222222";
const contentId = "33333333-3333-4333-8333-333333333333";
const supporterId = "44444444-4444-4444-8444-444444444444";
const volunteerId = "55555555-5555-4555-8555-555555555555";

const rows = {
  adoption_case: [{ id: caseId, applicant_name: "Fixture adopter" }],
  animals: [{ id: animalId, name: "MISO", name_en: "Miso", code: "C-001" }],
  content_item: [{ id: contentId, title: "Fixture story", slug: "good-news-story" }],
  supporter: [{ id: supporterId, name: "Fixture supporter", email: "supporter@example.test" }],
  volunteer_profile: [{ id: volunteerId, display_name: "Fixture volunteer" }],
};

describe("QuickNav record search service", () => {
  test("admin searches all supported tables and maps records to their detail routes", async () => {
    const fake = fakeClient(rows);
    const results = await searchAdminQuickNavRecords(fake.client, "admin", "MISO");
    expect(fake.calls.map((call) => call.table)).toEqual([
      "adoption_case",
      "animals",
      "content_item",
      "supporter",
      "volunteer_profile",
    ]);
    expect(results.find((record) => record.kind === "animal")).toEqual({
      id: animalId,
      kind: "animal",
      label: "MISO",
      meta: "Miso · #C-001",
      href: `/admin/animals/${animalId}/edit`,
    });
    expect(results.find((record) => record.kind === "adoption_case")?.href).toBe(
      `/admin/applications/${caseId}?workflow=case`,
    );
    expect(results.find((record) => record.kind === "content")?.meta).toBe("good-news-story");
    expect(results.find((record) => record.kind === "supporter")?.meta).toBe(
      "supporter@example.test",
    );
    expect(results.find((record) => record.kind === "volunteer")?.href).toBe(
      `/admin/volunteers/people/${volunteerId}`,
    );
  });

  test("staff never queries supporters and treasurer queries only supporters", async () => {
    const staffFake = fakeClient(rows);
    const staffResults = await searchAdminQuickNavRecords(staffFake.client, "staff", "Fi");
    expect(staffFake.calls.map((call) => call.table)).toEqual([
      "adoption_case",
      "animals",
      "content_item",
      "volunteer_profile",
    ]);
    expect(staffResults.some((record) => record.kind === "supporter")).toBe(false);

    const treasurerFake = fakeClient(rows);
    const treasurerResults = await searchAdminQuickNavRecords(
      treasurerFake.client,
      "treasurer",
      "supporter",
    );
    expect(treasurerFake.calls.map((call) => call.table)).toEqual(["supporter"]);
    expect(treasurerResults.map((record) => record.kind)).toEqual(["supporter"]);
  });

  test("enforces minimum and maximum query lengths without querying tables", async () => {
    const fake = fakeClient(rows);
    expect(await searchAdminQuickNavRecords(fake.client, "admin", "a")).toEqual([]);
    expect(await searchAdminQuickNavRecords(fake.client, "admin", "a".repeat(81))).toEqual([]);
    expect(fake.calls).toEqual([]);
  });

  test("uses the harmless literal operand and exact UUID animal match", async () => {
    const fake = fakeClient(rows);
    await searchAdminQuickNavRecords(fake.client, "admin", "50%_off");
    expect(fake.calls[1]?.or).toContain("\\%");
    const uuidFake = fakeClient(rows);
    await searchAdminQuickNavRecords(uuidFake.client, "admin", animalId);
    expect(uuidFake.calls[1]?.or).toContain(`,id.eq.${animalId}`);
  });
});
