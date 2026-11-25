import { expect, test } from "bun:test";

import { limitAdoptionSubmission } from "./rateLimit.server";

const unavailable = { ok: false, unavailable: true };

test("adoption rate limiting respects an Upstash denial without falling back", async () => {
  const denied = { ok: false, reset: 123456 };
  const decision = await limitAdoptionSubmission("192.0.2.10", "photos", {
    primary: async (_ip, options) => {
      expect(options).toMatchObject({ max: 10, requireAvailability: true });
      return denied;
    },
    fallback: async () => {
      throw new Error("A denial must not be retried against the fallback");
    },
  });
  expect(decision).toEqual(denied);
});

test("an unavailable primary uses the scoped database decision and hashed client key", async () => {
  for (const scope of ["photos", "application"] as const) {
    const decision = await limitAdoptionSubmission("192.0.2.10", scope, {
      primary: async () => unavailable,
      fallback: async (receivedScope, key) => {
        expect(receivedScope).toBe(scope);
        expect(key).toMatch(/^[0-9a-f]{64}$/);
        return { ok: scope === "photos", reset: 123456 };
      },
    });
    expect(decision).toEqual({ ok: scope === "photos", reset: 123456 });
  }
});

test("adoption still fails closed when neither limiter can return a decision", async () => {
  const decision = await limitAdoptionSubmission("192.0.2.10", "application", {
    primary: async () => unavailable,
    fallback: async () => ({ ok: true }),
  });
  expect(decision).toEqual(unavailable);
});
