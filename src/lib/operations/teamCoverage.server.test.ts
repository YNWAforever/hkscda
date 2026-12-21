import { describe, expect, test } from "bun:test";

import { sanitizeTeamCoverage } from "./teamCoverage.server";

const ownerId = "11111111-1111-4111-8111-111111111111";

export const sampleCoverage = {
  generatedAt: "2026-12-21T02:00:00.000Z",
  domains: [
    {
      domain: "adoption" as const,
      handoffAllowed: true,
      totalOpenCount: 5,
      unassignedCount: 2,
      overdueCount: 1,
      inactiveAssignedCount: 1,
      oldestOpenAt: "2026-12-01T00:00:00.000Z",
      oldestUnassignedAt: "2026-12-02T00:00:00.000Z",
      oldestOverdueDueAt: "2026-12-05T00:00:00.000Z",
      oldestInactiveAt: "2026-12-03T00:00:00.000Z",
      owners: [
        {
          ownerId,
          email: "staff@example.test",
          role: "staff",
          accountState: "disabled" as const,
          count: 1,
          overdueCount: 1,
          oldestAt: "2026-12-03T00:00:00.000Z",
        },
      ],
    },
    {
      domain: "supporter" as const,
      handoffAllowed: true,
      totalCount: 120,
      unassignedCount: 30,
      inactiveAssignedCount: 0,
      oldestUnassignedAt: "2025-01-01T00:00:00.000Z",
      oldestInactiveAt: null,
      owners: [],
    },
    {
      domain: "sponsorship" as const,
      handoffAllowed: false,
      totalOpenCount: 3,
      unassignedCount: 0,
      inactiveAssignedCount: 0,
      oldestOpenAt: "2026-12-10T00:00:00.000Z",
      oldestUnassignedAt: null,
      oldestInactiveAt: null,
      owners: [],
    },
  ],
};

describe("team coverage payload", () => {
  test("accepts the allowlisted counts-only response", () => {
    expect(sanitizeTeamCoverage(sampleCoverage)).toEqual(sampleCoverage);
  });

  test("fails closed when a domain or owner carries unlisted fields", () => {
    expect(() =>
      sanitizeTeamCoverage({
        ...sampleCoverage,
        domains: [{ ...sampleCoverage.domains[0], notes: "private note" }],
      }),
    ).toThrow();
    expect(() =>
      sanitizeTeamCoverage({
        ...sampleCoverage,
        domains: [
          {
            ...sampleCoverage.domains[0],
            owners: [
              {
                ...sampleCoverage.domains[0]!.owners[0],
                supporterPhone: "00000000",
              },
            ],
          },
        ],
      }),
    ).toThrow();
  });

  test("rejects malformed owner ids, negative counts and unknown domains", () => {
    expect(() =>
      sanitizeTeamCoverage({
        ...sampleCoverage,
        domains: [{ ...sampleCoverage.domains[0], unassignedCount: -1 }],
      }),
    ).toThrow();
    expect(() =>
      sanitizeTeamCoverage({
        ...sampleCoverage,
        domains: [{ ...sampleCoverage.domains[0], domain: "payments" }],
      }),
    ).toThrow();
    expect(() =>
      sanitizeTeamCoverage({
        ...sampleCoverage,
        domains: [
          {
            ...sampleCoverage.domains[0],
            owners: [{ ...sampleCoverage.domains[0]!.owners[0], ownerId: "not-a-uuid" }],
          },
        ],
      }),
    ).toThrow();
  });
});
