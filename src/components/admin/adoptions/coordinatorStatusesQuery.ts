import { queryOptions } from "@tanstack/react-query";

import type { CoordinatorStatus } from "../../../lib/adoptions/types";
import { fetchCoordinatorJson } from "./api";

export const coordinatorStatusesQuery = queryOptions({
  queryKey: ["coordinator-statuses"] as const,
  queryFn: ({ signal }) =>
    fetchCoordinatorJson<{ statuses: CoordinatorStatus[] }>("/api/admin/adoptions/statuses", {
      signal,
    }),
  staleTime: 5 * 60 * 1000,
});
