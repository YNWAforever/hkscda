import { expect, test } from "bun:test";

import {
  enforceRateLimitWithFallback,
  fallbackRateLimitScope,
  rateLimitWindowSeconds,
} from "./rateLimitFallback.server";

const unavailable = { ok: false, unavailable: true } as const;

test("production uses the database decision without contacting the Upstash limiter", async () => {
  for (const databaseResult of [
    { ok: true, reset: 1_800_000 },
    { ok: false, reset: 1_700_000 },
  ]) {
    const decision = await enforceRateLimitWithFallback(
      "192.0.2.10",
      { prefix: "public-form", max: 5, window: "1 m", requireAvailability: true },
      {
        database: async () => databaseResult,
        upstream: async () => {
          throw new Error("Upstash must not be contacted while the database can answer");
        },
        isProduction: true,
      },
    );
    expect(decision).toEqual(databaseResult);
  }
});

test("database decisions receive the sanitised scope and a hashed subject", async () => {
  const seen: unknown[] = [];
  const decision = await enforceRateLimitWithFallback(
    "ip:203.0.113.9",
    { prefix: "supporter-recovery", max: 5, window: "1 h", requireAvailability: true },
    {
      database: async (input) => {
        seen.push(input);
        return { ok: true, reset: 1_800_000_000_000 };
      },
      isProduction: true,
    },
  );
  expect(decision).toEqual({ ok: true, reset: 1_800_000_000_000 });
  expect(seen).toHaveLength(1);
  const input = seen[0] as {
    scope: string;
    subjectHash: string;
    limit: number;
    windowSeconds: number;
  };
  expect(input.scope).toBe("supporter-recovery");
  expect(input.subjectHash).toMatch(/^[0-9a-f]{64}$/);
  expect(input.subjectHash).not.toContain("203.0.113.9");
  expect(input.limit).toBe(5);
  expect(input.windowSeconds).toBe(3600);
});

test("a database denial is returned as a real limit decision", async () => {
  const decision = await enforceRateLimitWithFallback(
    "198.51.100.4",
    { prefix: "donations", max: 5, window: "1 m", requireAvailability: true },
    {
      database: async () => ({ ok: false, reset: 1_700_000 }),
      isProduction: true,
    },
  );
  expect(decision).toEqual({ ok: false, reset: 1_700_000 });
});

test("production falls back to the bounded Upstash limiter when the database cannot decide", async () => {
  for (const database of [
    async () => {
      throw new Error("database unreachable");
    },
    async () => ({ ok: "yes", reset: 1 }),
    async () => ({ ok: true }),
    async () => null,
  ]) {
    const errors: unknown[] = [];
    const upstreamResult = { ok: false, reset: 1_700_000 };
    const decision = await enforceRateLimitWithFallback(
      "198.51.100.5",
      { prefix: "volunteer", max: 5, window: "1 m", requireAvailability: true },
      {
        database,
        upstream: async () => upstreamResult,
        isProduction: true,
        logger: { error: (...args) => errors.push(args) },
      },
    );
    expect(decision).toEqual(upstreamResult);
    expect(errors).toHaveLength(1);
  }
});

test("the endpoint still fails closed when every production limiter cannot decide", async () => {
  for (const fallback of [
    async () => {
      throw new Error("database unreachable");
    },
    async () => ({ ok: "yes", reset: 1 }),
    async () => ({ ok: true }),
    async () => null,
  ]) {
    const errors: unknown[] = [];
    const decision = await enforceRateLimitWithFallback(
      "198.51.100.5",
      { prefix: "volunteer", max: 5, window: "1 m", requireAvailability: true },
      {
        database: fallback,
        upstream: async () => unavailable,
        isProduction: true,
        logger: { error: (...args) => errors.push(args) },
      },
    );
    expect(decision).toEqual(unavailable);
  }
});

test("outside production, an unavailable Redis limiter still falls back to the database", async () => {
  const decision = await enforceRateLimitWithFallback(
    "192.0.2.11",
    { prefix: "public-form", max: 5, window: "1 m", requireAvailability: true },
    {
      database: async () => ({ ok: false, reset: 1_700_000 }),
      upstream: async () => unavailable,
      isProduction: false,
    },
  );
  expect(decision).toEqual({ ok: false, reset: 1_700_000 });
});

test("outside production, a healthy Redis decision does not touch the database", async () => {
  const decision = await enforceRateLimitWithFallback(
    "192.0.2.12",
    { prefix: "public-form", max: 5, window: "1 m" },
    {
      database: async () => {
        throw new Error("database must not run while Redis can answer");
      },
      upstream: async () => ({ ok: true, limit: 5, remaining: 4, reset: 1_700_000 }),
      isProduction: false,
    },
  );
  expect(decision).toEqual({ ok: true, limit: 5, remaining: 4, reset: 1_700_000 });
});

test("unrepresentable scopes skip the database and use the upstream limiter", async () => {
  const decision = await enforceRateLimitWithFallback(
    "192.0.2.13",
    { prefix: "bad prefix!", max: 5, window: "1 m", requireAvailability: true },
    {
      database: async () => {
        throw new Error("database must not run for an invalid scope");
      },
      upstream: async () => ({ ok: true }),
      isProduction: true,
    },
  );
  expect(decision).toEqual({ ok: true });
});

test("windows convert to whole seconds and reject unrepresentable values", () => {
  expect(rateLimitWindowSeconds("1 m")).toBe(60);
  expect(rateLimitWindowSeconds("1 h")).toBe(3600);
  expect(rateLimitWindowSeconds("30 s")).toBe(30);
  expect(rateLimitWindowSeconds("1 d")).toBe(86_400);
  expect(rateLimitWindowSeconds("500 ms")).toBe(1);
  expect(rateLimitWindowSeconds("2 d")).toBeNull();
});

test("scopes are the sanitised limiter prefix", () => {
  expect(fallbackRateLimitScope("supporter-recovery")).toBe("supporter-recovery");
  expect(fallbackRateLimitScope("Adoption Photo Upload")).toBe("adoption-photo-upload");
  expect(fallbackRateLimitScope("x".repeat(65))).toBeNull();
});
