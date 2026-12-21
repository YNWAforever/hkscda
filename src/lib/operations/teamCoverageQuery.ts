import { queryOptions } from "@tanstack/react-query";

import type { AdminIdentity } from "../admin/access";
import { fetchAdminJson } from "../admin/http";
import type { TeamCoverage } from "./teamCoverage.server";

type CoverageAdmin =
  | Partial<Pick<AdminIdentity, "authUserId" | "role" | "status">>
  | null
  | undefined;

export type TeamCoverageResponse = { coverage: TeamCoverage };

export function teamCoverageQueryOptions(admin: CoverageAdmin, options: { live?: boolean } = {}) {
  return queryOptions({
    queryKey: ["admin-team-coverage", admin?.authUserId, admin?.role, admin?.status],
    queryFn: ({ signal }) =>
      fetchAdminJson<TeamCoverageResponse>("/api/admin/team-coverage", { signal }),
    enabled: admin?.status === "active",
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    retry: false,
    ...(options.live ? { refetchInterval: 60_000 } : {}),
  });
}
