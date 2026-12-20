import { queryOptions } from "@tanstack/react-query";

import type { AdminIdentity } from "./access";
import { fetchAdminJson } from "./http";
import type { SetupHealthResponse } from "./setupHealth";

type SetupHealthAdmin = Pick<AdminIdentity, "authUserId" | "role" | "status"> | null | undefined;

export function setupHealthQueryOptions(admin: SetupHealthAdmin) {
  return queryOptions({
    queryKey: ["admin-setup-health", admin?.authUserId, admin?.role, admin?.status],
    queryFn: ({ signal }) =>
      fetchAdminJson<SetupHealthResponse>("/api/admin/setup-health", { signal }),
    enabled: admin?.status === "active",
    staleTime: 20_000,
    gcTime: 5 * 60_000,
  });
}
