import { queryOptions } from "@tanstack/react-query";

import type { AdminIdentity } from "./access";
import type { CatchUpResponse } from "./catchUp";
import { fetchAdminJson } from "./http";

type CatchUpAdmin = Pick<AdminIdentity, "authUserId" | "role" | "status"> | null | undefined;

export function catchUpQueryOptions(admin: CatchUpAdmin) {
  return queryOptions({
    queryKey: ["admin-catch-up", admin?.authUserId, admin?.role, admin?.status],
    queryFn: ({ signal }) => fetchAdminJson<CatchUpResponse>("/api/admin/catch-up", { signal }),
    enabled: admin?.status === "active",
    staleTime: 15_000,
    gcTime: 5 * 60_000,
  });
}
