import { expect, test } from "bun:test";

import {
  enforceRateLimitWithFallback,
  fallbackRateLimitScope,
  rateLimitWindowSeconds,
} from "./rateLimitFallback.server";

const unavailable = { ok: false, unavailable: true } as const;

test("a decision from the primary limiter is never retried against the fallback", async () => {
  for (const primaryResult of [{ ok: true }, { ok: false, reset: 1_700_000 }]) {
    const decision = await enforceRateLimitWithFallback(
      "192.0.2.10",
      { prefix: "public-form", max: 5, window: "1 m", requireAvailability: true },
      {
        primary: async () => primaryResult,
        fallback: async () => {
          throw new Error("fallback must not run while the primary can answer");
        },
      },
    );
    expect(decision).toEqual(primaryResult);
  }
});

test("an unavailable primary falls back to the shared counter with a hashed subject", async () => {
  const seen: unknown[] = [];
  const decision = await enforceRateLimitWithFallback(
    "ip:203.0.113.9",
    { prefix: "supporter-recovery", max: 5, window: "1 h", requireAvailability: true },
    {
      primary: async () => unavailable,
      fallback: async (input) => {
        seen.push(input);
        return { ok: true, reset: 1_800_000_000_000 };
      },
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

test("a fallback denial is returned as a real limit decision", async () => {
  const decision = await enforceRateLimitWithFallback(
    "198.51.100.4",
    { prefix: "donations", max: 5, window: "1 m", requireAvailability: true },
    {
      primary: async () => unavailable,
      fallback: async () => ({ ok: false, reset: 1_700_000 }),
    },
  );
  expect(decision).toEqual({ ok: false, reset: 1_700_000 });
});

test("the endpoint still fails closed when the fallback also cannot decide", async () => {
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
        primary: async () => unavailable,
        fallback,
        logger: { error: (...args) => errors.push(args) },
      },
    );
    expect(decision).toEqual(unavailable);
  }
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
