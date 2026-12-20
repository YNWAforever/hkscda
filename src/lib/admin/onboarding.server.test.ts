import { describe, expect, test } from "bun:test";

import type { AdminRole } from "./access";
import type { OnboardingCommand, OnboardingStepId } from "./onboarding";
import {
  readOnboarding,
  updateOnboarding,
  type OnboardingAccountActivity,
  type OnboardingActor,
  type OnboardingRepository,
  type OnboardingStoredState,
} from "./onboarding.server";

const NOW = new Date("2026-12-20T12:00:00.000Z");
const actorFor = (role: AdminRole = "admin"): OnboardingActor => ({
  authUserId: "11111111-1111-4111-8111-111111111111",
  role,
  email: `${role}@example.test`,
});

function makeRepository(
  options: {
    activity?: OnboardingAccountActivity;
    stored?: OnboardingStoredState | null;
    onApply?: () => void;
  } = {},
) {
  let stored: OnboardingStoredState | null = options.stored ?? null;
  const commands: OnboardingCommand[] = [];
  const repository: OnboardingRepository = {
    readAccountActivity: async () =>
      options.activity ?? { createdAt: "2026-12-01T00:00:00.000Z", inviteAcceptedAt: null },
    readState: async () => stored,
    async applyCommand(actor, command, now) {
      options.onApply?.();
      commands.push(command);
      const current =
        stored && stored.role === actor.role && Array.isArray(stored.completedSteps)
          ? (stored.completedSteps as unknown[]).filter(
              (value): value is OnboardingStepId => typeof value === "string",
            )
          : [];
      const steps = new Set<OnboardingStepId>(current);
      let dismissedAt = stored?.role === actor.role ? stored.dismissedAt : null;
      if (command.action === "complete_step") steps.add(command.stepId);
      if (command.action === "dismiss") dismissedAt = now;
      if (command.action === "reopen") dismissedAt = null;
      stored = {
        role: actor.role,
        completedSteps: [...steps],
        dismissedAt,
      };
      return stored;
    },
  };
  return { repository, commands, getStored: () => stored };
}

describe("onboarding server state", () => {
  test("detects new accounts and recent re-invitations without treating old accounts as new", async () => {
    const fresh = await readOnboarding(
      actorFor(),
      makeRepository({
        activity: { createdAt: "2026-12-19T00:00:00.000Z", inviteAcceptedAt: null },
      }).repository,
      () => NOW,
    );
    expect(fresh).toMatchObject({
      role: "admin",
      isNewAccount: true,
      started: false,
      completedStepIds: [],
      dismissed: false,
    });

    const reinvited = await readOnboarding(
      actorFor("staff"),
      makeRepository({
        activity: {
          createdAt: "2025-01-01T00:00:00.000Z",
          inviteAcceptedAt: "2026-12-10T00:00:00.000Z",
        },
      }).repository,
      () => NOW,
    );
    expect(reinvited.isNewAccount).toBe(true);

    const old = await readOnboarding(
      actorFor(),
      makeRepository({
        activity: {
          createdAt: "2025-01-01T00:00:00.000Z",
          inviteAcceptedAt: "2026-01-01T00:00:00.000Z",
        },
      }).repository,
      () => NOW,
    );
    expect(old.isNewAccount).toBe(false);
    expect(old.started).toBe(false);
  });

  test("resets progress after a role change while keeping started true", async () => {
    const repo = makeRepository({
      stored: {
        role: "staff",
        completedSteps: ["adoption_queue"],
        dismissedAt: "2026-12-10T00:00:00.000Z",
      },
    });
    const result = await readOnboarding(actorFor("treasurer"), repo.repository, () => NOW);
    expect(result).toMatchObject({
      role: "treasurer",
      started: true,
      completedStepIds: [],
      dismissed: false,
      allCompleted: false,
    });
  });

  test("completes allowed steps, rejects another role's step, and preserves progress on reopen", async () => {
    const admin = actorFor("admin");
    const repo = makeRepository();
    const invalid = await updateOnboarding(
      admin,
      { action: "complete_step", stepId: "supporter_records" },
      repo.repository,
      () => NOW,
    );
    expect(invalid).toEqual({ kind: "invalid" });
    expect(repo.commands).toHaveLength(0);

    await updateOnboarding(
      admin,
      { action: "complete_step", stepId: "quick_nav" },
      repo.repository,
      () => NOW,
    );
    await updateOnboarding(
      admin,
      { action: "complete_step", stepId: "setup_health" },
      repo.repository,
      () => NOW,
    );
    const dismissed = await updateOnboarding(
      admin,
      { action: "dismiss" },
      repo.repository,
      () => NOW,
    );
    expect(dismissed.kind === "updated" && dismissed.response.dismissed).toBe(true);
    const reopened = await updateOnboarding(
      admin,
      { action: "reopen" },
      repo.repository,
      () => NOW,
    );
    expect(reopened.kind === "updated" && reopened.response.completedStepIds).toEqual([
      "quick_nav",
      "setup_health",
    ]);
    expect(reopened.kind === "updated" && reopened.response.dismissed).toBe(false);
  });

  test("concurrent completion commands are applied by the repository without losing steps", async () => {
    const admin = actorFor("admin");
    const repo = makeRepository();
    await Promise.all([
      updateOnboarding(
        admin,
        { action: "complete_step", stepId: "adoption_queue" },
        repo.repository,
        () => NOW,
      ),
      updateOnboarding(
        admin,
        { action: "complete_step", stepId: "content_review" },
        repo.repository,
        () => NOW,
      ),
    ]);
    const final = await readOnboarding(admin, repo.repository, () => NOW);
    expect(final.completedStepIds).toEqual(["adoption_queue", "content_review"]);
    expect(final.started).toBe(true);
  });
});
