import { expect, test } from "bun:test";

import { parseAdoptionImportCsv } from "./import";
import { createAdoptionImpactImportHandlers } from "./http.server";
import { AdoptionImpactConflictError } from "./service";

test("reads the monthly template with a BOM, CRLF, quotes, and explicit zeros", () => {
  expect(
    parseAdoptionImportCsv(
      '\uFEFFmonth,cat_count,dog_count,total\r\n"2025-04",6,13,19\r\n2025-05,0,0,0\r\n',
    ),
  ).toEqual([
    { month: "2025-04", catCount: 6, dogCount: 13 },
    { month: "2025-05", catCount: 0, dogCount: 0 },
  ]);
});

test.each([
  "2025-04,,13,13",
  "2025-04,6,13,18",
  "2025-13,6,13,19",
  "2025-04,90000,20000,110000",
  "2025-04,6,13,19\n2025-04,7,12,19",
])("rejects malformed, inconsistent, or duplicate rows: %s", (rows) =>
  expect(() => parseAdoptionImportCsv(`month,cat_count,dog_count,total\n${rows}`)).toThrow(),
);

test("checks staff authorization before calling the import service", async () => {
  const handlers = createAdoptionImpactImportHandlers({
    requireAdmin: async () => {
      throw new Response("Forbidden", { status: 403 });
    },
    service: {
      preview: async () => {
        throw new Error("Unauthorized preview");
      },
      commit: async () => {
        throw new Error("Unauthorized import");
      },
      history: async () => {
        throw new Error("Unauthorized history");
      },
    },
  });
  for (const handler of Object.values(handlers)) {
    const result = await handler({
      request: new Request("https://fixture.invalid/api/admin/adoption-impact"),
    });
    expect(result.status).toBe(403);
    expect(result.headers.get("cache-control")).toBe("no-store");
  }
});

test("commits under the verified actor and returns a conflict on stale figures", async () => {
  const handlers = createAdoptionImpactImportHandlers({
    requireAdmin: async () => ({ authUserId: "verified-actor" }),
    service: {
      preview: async () => [],
      history: async () => [],
      commit: async (actor, input) => {
        expect(actor).toBe("verified-actor");
        expect(input).toEqual({ rows: [] });
        throw new AdoptionImpactConflictError("Stale preview");
      },
    },
  });
  const result = await handlers.commit({
    request: new Request("https://fixture.invalid/api/admin/adoption-impact", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ rows: [] }),
    }),
  });
  expect(result.status).toBe(409);
});
