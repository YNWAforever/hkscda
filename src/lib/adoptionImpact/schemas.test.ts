import { describe, expect, test } from "bun:test";

import { adoptionImpactClearSchema, adoptionImpactSaveSchema } from "./schemas";

describe("adoption impact schemas", () => {
  test("accept a YYYY-MM month and a bounded count", () => {
    expect(
      adoptionImpactSaveSchema.parse({ month: "2026-03", count: 12, expectedVersion: 0 }),
    ).toEqual({ month: "2026-03", count: 12, expectedVersion: 0 });
    expect(adoptionImpactClearSchema.parse({ month: "2026-03", expectedVersion: 2 })).toEqual({
      month: "2026-03",
      expectedVersion: 2,
    });
  });

  test("reject a malformed month, an out-of-range count and unknown keys", () => {
    for (const month of ["2026-3", "2026-13", "2026-00", "March", ""])
      expect(() =>
        adoptionImpactSaveSchema.parse({ month, count: 1, expectedVersion: 0 }),
      ).toThrow();
    for (const count of [-1, 100001, 1.5])
      expect(() =>
        adoptionImpactSaveSchema.parse({ month: "2026-03", count, expectedVersion: 0 }),
      ).toThrow();
    expect(() =>
      adoptionImpactSaveSchema.parse({
        month: "2026-03",
        count: 1,
        expectedVersion: 0,
        actorUserId: "forged",
      }),
    ).toThrow();
  });
});
