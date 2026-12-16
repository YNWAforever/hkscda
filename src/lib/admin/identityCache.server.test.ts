import { describe, expect, test } from "bun:test";
import type { Redis } from "@upstash/redis";

import { createUpstashSharedIdentityCache, type SharedIdentityEntry } from "./identityCache.server";

const ENTRY: SharedIdentityEntry = {
  admin: {
    id: "admin-row",
    authUserId: "auth-user",
    email: "admin@example.com",
    role: "admin",
    status: "active",
  },
  expiresAt: 10_000,
  epoch: 3,
};

function fakeRedis(initial: { entry?: string | null; epoch?: string | null } = {}) {
  let entry = initial.entry ?? null;
  let epoch = initial.epoch ?? null;
  let storedOptions: unknown;
  const redis = {
    mget: async () => [entry, epoch],
    set: async (_key: string, value: string, options: unknown) => {
      entry = value;
      storedOptions = options;
      return "OK";
    },
    incr: async () => {
      epoch = String(Number(epoch ?? 0) + 1);
      return Number(epoch);
    },
  };
  return {
    redis: redis as unknown as Redis,
    read: () => ({ entry, epoch, storedOptions }),
  };
}

describe("shared admin identity cache", () => {
  test("reads a verified entry together with the current epoch", async () => {
    const { redis } = fakeRedis({ entry: JSON.stringify(ENTRY), epoch: "3" });
    const cache = createUpstashSharedIdentityCache(redis);

    await expect(cache.lookup("hash")).resolves.toEqual({ entry: ENTRY, epoch: 3 });
  });

  test("rejects malformed, inactive or non-admin cached entries", async () => {
    for (const invalid of [
      "not-json",
      JSON.stringify({ ...ENTRY, admin: { ...ENTRY.admin, status: "disabled" } }),
      JSON.stringify({ ...ENTRY, admin: { ...ENTRY.admin, role: "owner" } }),
      JSON.stringify({ ...ENTRY, epoch: "three" }),
    ]) {
      const { redis } = fakeRedis({ entry: invalid, epoch: "1" });
      await expect(createUpstashSharedIdentityCache(redis).lookup("hash")).resolves.toEqual({
        entry: null,
        epoch: 1,
      });
    }
  });

  test("stores with the bounded TTL and invalidates by advancing the epoch", async () => {
    const fake = fakeRedis({ epoch: "4" });
    const cache = createUpstashSharedIdentityCache(fake.redis);

    await cache.store("hash", ENTRY, 9_500);
    expect(JSON.parse(fake.read().entry ?? "null")).toEqual(ENTRY);
    expect(fake.read().storedOptions).toEqual({ px: 9_500 });

    await cache.invalidateAll();
    expect(fake.read().epoch).toBe("5");
  });
});
