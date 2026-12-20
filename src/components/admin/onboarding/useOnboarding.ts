import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import type { AdminIdentity, AdminRole, AdminStatus } from "../../../lib/admin/access";
import { fetchAdminJson } from "../../../lib/admin/http";
import type { OnboardingResponse, OnboardingStepId } from "../../../lib/admin/onboarding";
import { shouldShowOnboarding } from "../../../lib/admin/onboarding";
import { onboardingQueryKey, onboardingQueryOptions } from "../../../lib/admin/onboardingQuery";

export type OnboardingAdmin =
  | {
      authUserId: string;
      role: AdminRole;
      status: AdminStatus;
    }
  | null
  | undefined;

function isActiveAdmin(admin: OnboardingAdmin): admin is Pick<
  AdminIdentity,
  "authUserId" | "role" | "status"
> & {
  status: "active";
} {
  return Boolean(admin && admin.status === "active");
}

function updateOnboardingCache(
  queryClient: ReturnType<typeof useQueryClient>,
  admin: OnboardingAdmin,
  response: OnboardingResponse,
) {
  if (!isActiveAdmin(admin) || response.role !== admin.role) return;
  queryClient.setQueryData(onboardingQueryKey(admin), response);
}

export function useOnboardingMutations(admin: OnboardingAdmin) {
  const queryClient = useQueryClient();
  const complete = useMutation({
    mutationFn: (stepId: OnboardingStepId) =>
      fetchAdminJson<OnboardingResponse>("/api/admin/onboarding", {
        method: "POST",
        body: JSON.stringify({ action: "complete_step", stepId }),
      }),
    onSuccess: (response) => updateOnboardingCache(queryClient, admin, response),
  });
  const dismiss = useMutation({
    mutationFn: () =>
      fetchAdminJson<OnboardingResponse>("/api/admin/onboarding", {
        method: "POST",
        body: JSON.stringify({ action: "dismiss" }),
      }),
    onSuccess: (response) => updateOnboardingCache(queryClient, admin, response),
  });
  const reopen = useMutation({
    mutationFn: () =>
      fetchAdminJson<OnboardingResponse>("/api/admin/onboarding", {
        method: "POST",
        body: JSON.stringify({ action: "reopen" }),
      }),
    onSuccess: (response) => updateOnboardingCache(queryClient, admin, response),
  });
  return { complete, dismiss, reopen };
}

export function useOnboarding(admin: OnboardingAdmin, enabled = true) {
  const query = useQuery({
    ...onboardingQueryOptions(admin),
    enabled: Boolean(enabled && isActiveAdmin(admin)),
  });
  const mutations = useOnboardingMutations(admin);
  return { query, ...mutations };
}

/**
 * Records a completed destination (or QuickNav open) only once the guide is active for this actor.
 * Old accounts that never opened Start Here do not accumulate hidden progress, and dismissed
 * guides stay dismissed until someone chooses to reopen them.
 */
export function useOnboardingDestinationCompletion(
  admin: OnboardingAdmin,
  pathStep: OnboardingStepId | null,
  quickNavUsed: boolean,
) {
  const onboarding = useOnboarding(admin, Boolean(pathStep || quickNavUsed));
  const inFlight = useRef(new Set<OnboardingStepId>());
  const data = onboarding.query.data;

  useEffect(() => {
    if (!isActiveAdmin(admin) || !data || !shouldShowOnboarding(data)) return;
    const completed = new Set(data.completedStepIds);
    const candidates: Array<OnboardingStepId | null> = [
      pathStep,
      quickNavUsed ? "quick_nav" : null,
    ];
    const next = candidates.find((stepId): stepId is OnboardingStepId =>
      Boolean(stepId && !completed.has(stepId) && !inFlight.current.has(stepId)),
    );
    if (!next) return;
    inFlight.current.add(next);
    onboarding.complete.mutate(next, {
      onSettled: () => {
        inFlight.current.delete(next);
      },
    });
  }, [admin, data, pathStep, quickNavUsed, onboarding.complete]);

  return onboarding;
}
