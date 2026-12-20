import type { SupabaseClient } from "@supabase/supabase-js";

import type { AdminIdentity, AdminRole } from "./access";
import {
  isOnboardingStepForRole,
  ONBOARDING_NEW_ACCOUNT_WINDOW_DAYS,
  ONBOARDING_STEPS_BY_ROLE,
  type OnboardingCommand,
  type OnboardingResponse,
  type OnboardingStepId,
} from "./onboarding";

export type OnboardingActor = Pick<AdminIdentity, "authUserId" | "role" | "email">;

export type OnboardingAccountActivity = {
  createdAt: string | null;
  inviteAcceptedAt: string | null;
};

export type OnboardingStoredState = {
  role: string | null;
  completedSteps: unknown;
  dismissedAt: string | null;
};

export type OnboardingRepository = {
  readAccountActivity(actor: OnboardingActor): Promise<OnboardingAccountActivity>;
  readState(actor: OnboardingActor): Promise<OnboardingStoredState | null>;
  applyCommand(
    actor: OnboardingActor,
    command: OnboardingCommand,
    now: string,
  ): Promise<OnboardingStoredState>;
};

function optionalString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export function createSupabaseOnboardingRepository(client: SupabaseClient): OnboardingRepository {
  return {
    async readAccountActivity(actor) {
      const { data, error } = await client
        .from("admin_user")
        .select("created_at,invite_accepted_at")
        .eq("auth_user_id", actor.authUserId)
        .maybeSingle();
      if (error) throw error;
      return {
        createdAt: optionalString(data?.created_at),
        inviteAcceptedAt: optionalString(data?.invite_accepted_at),
      };
    },

    async readState(actor) {
      const { data, error } = await client
        .from("admin_onboarding_state")
        .select("role,completed_steps,dismissed_at")
        .eq("auth_user_id", actor.authUserId)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      return {
        role: optionalString(data.role),
        completedSteps: data.completed_steps,
        dismissedAt: optionalString(data.dismissed_at),
      };
    },

    async applyCommand(actor, command, now) {
      const { data, error } = await client.rpc("update_admin_onboarding_state", {
        p_actor: actor.authUserId,
        p_role: actor.role,
        p_action: command.action,
        p_step_id: command.action === "complete_step" ? command.stepId : null,
        p_now: now,
      });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row || typeof row !== "object") {
        throw new Error("Onboarding update returned no state");
      }
      const value = row as Record<string, unknown>;
      return {
        role: optionalString(value.role),
        completedSteps: value.completed_steps,
        dismissedAt: optionalString(value.dismissed_at),
      };
    },
  };
}

function normalizedState(
  raw: OnboardingStoredState | null,
  role: AdminRole,
): { completedStepIds: OnboardingStepId[]; dismissed: boolean } {
  if (!raw || raw.role !== role) return { completedStepIds: [], dismissed: false };
  const allowed = ONBOARDING_STEPS_BY_ROLE[role];
  const completed = new Set<OnboardingStepId>();
  if (Array.isArray(raw.completedSteps)) {
    for (const value of raw.completedSteps) {
      if (typeof value === "string" && allowed.includes(value as OnboardingStepId)) {
        completed.add(value as OnboardingStepId);
      }
    }
  }
  return {
    completedStepIds: allowed.filter((stepId) => completed.has(stepId)),
    dismissed: raw.dismissedAt !== null,
  };
}

function latestAccountDate(activity: OnboardingAccountActivity): number | null {
  let latest: number | null = null;
  for (const value of [activity.createdAt, activity.inviteAcceptedAt]) {
    if (!value) continue;
    const parsed = Date.parse(value);
    if (!Number.isFinite(parsed)) continue;
    latest = latest === null ? parsed : Math.max(latest, parsed);
  }
  return latest;
}

function isNewAccount(activity: OnboardingAccountActivity, now: Date): boolean {
  const latest = latestAccountDate(activity);
  if (latest === null) return false;
  const age = now.getTime() - latest;
  return age >= 0 && age <= ONBOARDING_NEW_ACCOUNT_WINDOW_DAYS * 24 * 60 * 60 * 1000;
}

function responseFor(
  role: AdminRole,
  activity: OnboardingAccountActivity,
  rawState: OnboardingStoredState | null,
  now: Date,
): OnboardingResponse {
  const state = normalizedState(rawState, role);
  return {
    role,
    isNewAccount: isNewAccount(activity, now),
    started: rawState !== null,
    completedStepIds: state.completedStepIds,
    dismissed: state.dismissed,
    allCompleted: state.completedStepIds.length === ONBOARDING_STEPS_BY_ROLE[role].length,
  };
}

export async function readOnboarding(
  actor: OnboardingActor,
  repository: OnboardingRepository,
  now: () => Date = () => new Date(),
): Promise<OnboardingResponse> {
  const [activity, rawState] = await Promise.all([
    repository.readAccountActivity(actor),
    repository.readState(actor),
  ]);
  return responseFor(actor.role, activity, rawState, now());
}

export async function updateOnboarding(
  actor: OnboardingActor,
  command: OnboardingCommand,
  repository: OnboardingRepository,
  now: () => Date = () => new Date(),
): Promise<{ kind: "updated"; response: OnboardingResponse } | { kind: "invalid" }> {
  if (command.action === "complete_step" && !isOnboardingStepForRole(actor.role, command.stepId)) {
    return { kind: "invalid" };
  }
  const nowDate = now();
  const [activity, rawState] = await Promise.all([
    repository.readAccountActivity(actor),
    repository.applyCommand(actor, command, nowDate.toISOString()),
  ]);
  return {
    kind: "updated",
    response: responseFor(actor.role, activity, rawState, nowDate),
  };
}
