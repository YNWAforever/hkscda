import { describe, expect, test } from "bun:test";

import {
  AdoptionImpactConflictError,
  AdoptionImpactWindowError,
  createAdoptionImpactService,
  type AdoptionImpactRepository,
} from "./service";

const actorUserId = "7d3ec361-f0a0-4300-8808-c34ed4e86542";
const now = () => new Date("2026-12-08T04:00:00.000Z");

function fixture(overrides: Partial<AdoptionImpactRepository> = {}) {
  const calls: {
    list?: string[];
    system?: string[];
    save?: unknown;
    clear?: unknown;
  } = {};
  const repo: AdoptionImpactRepository = {
    async list(monthKeys) {
      calls.list = monthKeys;
      return [{ month: "2026-03", count: 12, version: 2, updatedAt: "2026-03-08T00:00:00.000Z" }];
    },
    async systemCounts(months) {
      calls.system = months.map((month) => month.month);
      return { "2026-03": 1 };
    },
    async save(input) {
      calls.save = input;
      return { month: input.month, count: input.count, version: 1 };
    },
    async clear(input) {
      calls.clear = input;
      return { month: input.month, count: 0, version: input.expectedVersion };
    },
    ...overrides,
  };
  return { service: createAdoptionImpactService({ repo, now }), calls };
}

describe("adoption impact service", () => {
  test("lists the current 12 months with the system baseline and the manual figure", async () => {
    const { service, calls } = fixture();
    const window = await service.list();

    expect(calls.list).toHaveLength(12);
    expect(calls.list?.[0]).toBe("2026-01");
    expect(calls.list?.[11]).toBe("2026-12");
    expect(window.months).toHaveLength(12);
    expect(window.months[0]).toEqual({ month: "2026-01", systemCount: 0, manual: null });
    expect(window.months[2]).toEqual({
      month: "2026-03",
      systemCount: 1,
      manual: { count: 12, version: 2, updatedAt: "2026-03-08T00:00:00.000Z" },
    });
  });

  test("saves only a month inside the current window", async () => {
    const { service, calls } = fixture();
    await expect(
      service.save({
        actorUserId,
        input: { month: "2026-03", count: 9, expectedVersion: 2 },
      }),
    ).resolves.toEqual({ month: "2026-03", count: 9, version: 1 });
    expect(calls.save).toEqual({
      actorUserId,
      month: "2026-03",
      count: 9,
      expectedVersion: 2,
    });

    await expect(
      service.save({
        actorUserId,
        input: { month: "2025-12", count: 9, expectedVersion: 0 },
      }),
    ).rejects.toBeInstanceOf(AdoptionImpactWindowError);
  });

  test("rejects an invalid count and version before the repository", async () => {
    const { service, calls } = fixture();
    for (const input of [
      { month: "2026-03", count: -1, expectedVersion: 0 },
      { month: "2026-03", count: 100001, expectedVersion: 0 },
      { month: "2026-03", count: 1.5, expectedVersion: 0 },
      { month: "2026-03", count: 1, expectedVersion: -1 },
    ]) {
      await expect(service.save({ actorUserId, input })).rejects.toThrow();
    }
    expect(calls.save).toBeUndefined();
  });

  test("clears a versioned month inside the window", async () => {
    const { service, calls } = fixture();
    await expect(
      service.clear({ actorUserId, input: { month: "2026-03", expectedVersion: 2 } }),
    ).resolves.toEqual({ month: "2026-03", count: 0, version: 2 });
    expect(calls.clear).toEqual({ actorUserId, month: "2026-03", expectedVersion: 2 });

    await expect(
      service.clear({ actorUserId, input: { month: "2025-12", expectedVersion: 2 } }),
    ).rejects.toBeInstanceOf(AdoptionImpactWindowError);
  });

  test("does not hide a repository conflict", async () => {
    const { service } = fixture({
      async save() {
        throw new AdoptionImpactConflictError("stale");
      },
    });
    await expect(
      service.save({
        actorUserId,
        input: { month: "2026-03", count: 9, expectedVersion: 2 },
      }),
    ).rejects.toBeInstanceOf(AdoptionImpactConflictError);
  });
});
