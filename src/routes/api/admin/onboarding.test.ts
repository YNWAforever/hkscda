import { describe, expect, test } from "bun:test";

import type { OnboardingResponse } from "../../../lib/admin/onboarding";
import type { OnboardingActor } from "../../../lib/admin/onboarding.server";
import { createOnboardingHandler } from "./onboarding";

const url = "https://example.invalid/api/admin/onboarding";
const actor: OnboardingActor = {
  authUserId: "11111111-1111-4111-8111-111111111111",
  role: "admin",
  email: "admin@example.test",
};
const response: OnboardingResponse = {
  role: "admin",
  isNewAccount: true,
  started: false,
  completedStepIds: [],
  dismissed: false,
  allCompleted: false,
};

function handler(
  overrides: {
    read?: () => Promise<OnboardingResponse>;
    update?: (
      actor: OnboardingActor,
      command:
        | { action: "complete_step"; stepId: string }
        | { action: "dismiss" }
        | { action: "reopen" },
    ) => Promise<{ kind: "updated"; response: OnboardingResponse } | { kind: "invalid" }>;
  } = {},
) {
  return createOnboardingHandler({
    authorize: async () => actor,
    read: overrides.read ?? (async () => response),
    update: overrides.update ?? (async () => ({ kind: "updated" as const, response })),
  });
}

describe("onboarding API handler", () => {
  test("GET and POST return no-store JSON for the authorized actor", async () => {
    const commands: string[] = [];
    const handle = createOnboardingHandler({
      authorize: async () => actor,
      read: async (authorized) => {
        expect(authorized).toEqual(actor);
        return response;
      },
      update: async (_authorized, command) => {
        commands.push(command.action);
        return { kind: "updated", response };
      },
    });
    const get = await handle(new Request(url));
    expect(get.status).toBe(200);
    expect(get.headers.get("cache-control")).toBe("no-store");
    expect(await get.json()).toEqual(response);

    for (const command of [
      { action: "complete_step", stepId: "quick_nav" },
      { action: "dismiss" },
      { action: "reopen" },
    ]) {
      const post = await handle(
        new Request(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(command),
        }),
      );
      expect(post.status).toBe(200);
      expect(await post.json()).toEqual(response);
    }
    expect(commands).toEqual(["complete_step", "dismiss", "reopen"]);
  });

  test("rejects another role's step and malformed commands", async () => {
    const invalidStep = handler({
      update: async () => ({ kind: "invalid" }),
    });
    const res = await invalidStep(
      new Request(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "complete_step", stepId: "supporter_records" }),
      }),
    );
    expect(res.status).toBe(400);

    for (const body of [
      "{",
      JSON.stringify({ action: "reset" }),
      JSON.stringify({ action: "complete_step", stepId: "not_a_step" }),
    ]) {
      const response = await handler()(
        new Request(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
        }),
      );
      expect(response.status).toBe(400);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });

  test("rejects oversized bodies and unsupported methods", async () => {
    const large = await handler()(
      new Request(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "dismiss", padding: "x".repeat(2000) }),
      }),
    );
    expect(large.status).toBe(413);
    expect((await handler()(new Request(url, { method: "DELETE" }))).status).toBe(405);
  });

  test("preserves authorization failures and hides backend errors", async () => {
    const unauthorized = createOnboardingHandler({
      authorize: async () => {
        throw new Response("Unauthorized", { status: 401 });
      },
      read: async () => response,
      update: async () => ({ kind: "updated", response }),
    });
    expect((await unauthorized(new Request(url))).status).toBe(401);

    const originalError = console.error;
    console.error = () => {};
    try {
      const failed = handler({
        read: async () => {
          throw new Error("database password leaked");
        },
      });
      const res = await failed(new Request(url));
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: "Onboarding unavailable" });
    } finally {
      console.error = originalError;
    }
  });
});
