import { expect, test } from "bun:test";

import { limitAdoptionSubmission } from "./rateLimit.server";

const unavailable = { ok: false, unavailable: true };

test("production adoption rate limiting uses the scoped database decision without Redis", async () => {
  const denied = { ok: false, reset: 123456 };
  for (const scope of ["photos", "application"] as const) {
    const decision = await limitAdoptionSubmission("192.0.2.10", scope, {
      database: async (input) => {
        expect(input.scope).toBe(scope === "photos" ? "adoption-photo-upload-urls" : "adoption");
        expect(input.limit).toBe(scope === "photos" ? 10 : 5);
        expect(input.windowSeconds).toBe(60);
        expect(input.subjectHash).toMatch(/^[0-9a-f]{64}$/);
        return denied;
      },
      upstream: async () => {
        throw new Error("Upstash must not run while the database can answer");
      },
      isProduction: true,
    });
    expect(decision).toEqual(denied);
  }
});

test("production falls back to the bounded Redis limiter when the database is unavailable", async () => {
  const upstreamDecision = { ok: true, limit: 5, remaining: 4, reset: 123456 };
  const decision = await limitAdoptionSubmission("192.0.2.10", "application", {
    database: async () => {
      throw new Error("database unreachable");
    },
    upstream: async (_ip, options) => {
      expect(options).toMatchObject({ prefix: "adoption", max: 5, requireAvailability: true });
      return upstreamDecision;
    },
    isProduction: true,
    logger: { error: () => {} },
  });
  expect(decision).toEqual(upstreamDecision);
});

test("adoption still fails closed when neither limiter can return a decision", async () => {
  const decision = await limitAdoptionSubmission("192.0.2.10", "application", {
    database: async () => ({ ok: true }),
    upstream: async () => unavailable,
    isProduction: true,
    logger: { error: () => {} },
  });
  expect(decision).toEqual(unavailable);
});
