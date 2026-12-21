import { describe, expect, test } from "bun:test";

import type { TeamCoverage } from "../../../lib/operations/teamCoverage.server";
import {
  collectHandoffGaps,
  coverageQueueHref,
  inactiveHandoffSource,
  nextCoverageGap,
} from "./teamCoverageLogic";

const ownerOne = "11111111-1111-4111-8111-111111111111";
const ownerTwo = "22222222-2222-4222-8222-222222222222";

const coverage: TeamCoverage = {
  generatedAt: "2026-12-21T02:00:00.000Z",
  domains: [
    {
      domain: "adoption",
      handoffAllowed: false,
      totalOpenCount: 2,
      unassignedCount: 2,
      overdueCount: 0,
      inactiveAssignedCount: 0,
      oldestOpenAt: null,
      oldestUnassignedAt: null,
      oldestOverdueDueAt: null,
      oldestInactiveAt: null,
      owners: [],
    },
    {
      domain: "supporter",
      handoffAllowed: true,
      totalCount: 10,
      unassignedCount: 3,
      inactiveAssignedCount: 2,
      oldestUnassignedAt: null,
      oldestInactiveAt: null,
      owners: [
        {
          ownerId: ownerOne,
          email: "disabled@example.test",
          role: "treasurer",
          accountState: "disabled",
          count: 2,
          overdueCount: null,
          oldestAt: null,
        },
        {
          ownerId: ownerTwo,
          email: "active@example.test",
          role: "admin",
          accountState: "active",
          count: 5,
          overdueCount: null,
          oldestAt: null,
        },
      ],
    },
  ],
};

describe("team coverage links and gaps", () => {
  test("builds exact allowlisted queue links per domain", () => {
    expect(coverageQueueHref("adoption", { owner: "unassigned" })).toBe(
      "/admin/applications?owner=unassigned",
    );
    expect(coverageQueueHref("adoption", { owner: { userId: ownerOne }, overdue: true })).toBe(
      `/admin/applications?owner=user&ownerUser=${ownerOne}&overdue=true`,
    );
    expect(coverageQueueHref("supporter", { owner: { userId: ownerOne } })).toBe(
      `/admin/supporters?owner=user&ownerUser=${ownerOne}`,
    );
    expect(coverageQueueHref("sponsorship", { owner: "unassigned" })).toBe(
      "/admin/sponsorships?status=needs_followup&owner=unassigned",
    );
    expect(coverageQueueHref("sponsorship", { owner: { userId: ownerOne } })).toBe(
      `/admin/sponsorships?status=needs_followup&owner=user&ownerUser=${ownerOne}`,
    );
  });

  test("starts handoff from inactive owners first, only where the role can act", () => {
    expect(inactiveHandoffSource(coverage.domains[1]!)).toEqual({
      kind: "inactive",
      ownerIds: [ownerOne],
    });
    expect(collectHandoffGaps(coverage)).toEqual([
      {
        key: `supporter:owner:${ownerOne}`,
        domain: "supporter",
        source: { kind: "owner", ownerId: ownerOne },
      },
      { key: "supporter:unassigned", domain: "supporter", source: { kind: "unassigned" } },
    ]);
  });

  test("offers the next gap only when another exists", () => {
    expect(nextCoverageGap(coverage, `supporter:owner:${ownerOne}`)?.key).toBe(
      "supporter:unassigned",
    );
    expect(nextCoverageGap(coverage, "supporter:unassigned")).toEqual({
      key: `supporter:owner:${ownerOne}`,
      domain: "supporter",
      source: { kind: "owner", ownerId: ownerOne },
    });
    expect(nextCoverageGap(undefined, "supporter:unassigned")).toBeNull();
  });
});
