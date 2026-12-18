import { queryOptions } from "@tanstack/react-query";

import type { AdminIdentity } from "../admin/access";
import { fetchAdminJson } from "../admin/http";
import type { PersonalWorkOverview } from "./personalWork.server";
import type { TaskCard } from "./taskOverview.server";

type TaskOverviewAdmin = Pick<AdminIdentity, "authUserId" | "role" | "status"> | null | undefined;

export type TaskOverviewResponse = {
  cards: TaskCard[];
  personal?: PersonalWorkOverview;
};

export function taskOverviewQueryOptions(admin: TaskOverviewAdmin) {
  return queryOptions({
    queryKey: ["admin-task-overview", admin?.authUserId, admin?.role, admin?.status],
    queryFn: ({ signal }) =>
      fetchAdminJson<TaskOverviewResponse>("/api/admin/task-overview", { signal }),
    enabled: admin?.status === "active",
    staleTime: 30_000,
    gcTime: 5 * 60_000,
  });
}
