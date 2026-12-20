import { queryOptions } from "@tanstack/react-query";

import type { AdminIdentity } from "./access";
import { fetchAdminJson } from "./http";
import type { OnboardingResponse } from "./onboarding";

type OnboardingAdmin = Pick<AdminIdentity, "authUserId" | "role" | "status"> | null | undefined;

export const ADMIN_ONBOARDING_QUERY_KEY = "admin-onboarding";

export function onboardingQueryKey(admin: OnboardingAdmin) {
  return [ADMIN_ONBOARDING_QUERY_KEY, admin?.authUserId, admin?.role, admin?.status] as const;
}

export function onboardingQueryOptions(admin: OnboardingAdmin) {
  return queryOptions({
    queryKey: onboardingQueryKey(admin),
    queryFn: ({ signal }) =>
      fetchAdminJson<OnboardingResponse>("/api/admin/onboarding", { signal }),
    enabled: admin?.status === "active",
    staleTime: 15_000,
    gcTime: 5 * 60_000,
  });
}
