import { queryOptions } from "@tanstack/react-query";

import type { AdminIdentity } from "./access";
import { fetchAdminJson } from "./http";
import type { SetupHistoryResponse } from "./setupHistory";

type SetupHistoryAdmin = Pick<AdminIdentity, "authUserId" | "role" | "status"> | null | undefined;

export function setupHistoryQueryOptions(admin: SetupHistoryAdmin) {
  return queryOptions({
    queryKey: ["admin-setup-history", admin?.authUserId, admin?.role, admin?.status],
    queryFn: ({ signal }) =>
      fetchAdminJson<SetupHistoryResponse>("/api/admin/setup-history", { signal }),
    enabled: admin?.status === "active" && admin?.role === "admin",
    staleTime: 20_000,
    gcTime: 5 * 60_000,
  });
}
