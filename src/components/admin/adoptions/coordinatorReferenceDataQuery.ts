import { queryOptions } from "@tanstack/react-query";

import type { CoordinatorReferenceData } from "../../../lib/adoptions/types";
import { fetchCoordinatorJson } from "./api";

export const COORDINATOR_REFERENCE_DATA_QUERY_KEY = ["coordinator-reference-data"] as const;

export const coordinatorReferenceDataQuery = queryOptions({
  queryKey: COORDINATOR_REFERENCE_DATA_QUERY_KEY,
  queryFn: ({ signal }) =>
    fetchCoordinatorJson<CoordinatorReferenceData>("/api/admin/adoptions/reference-data", {
      signal,
    }),
  staleTime: 5 * 60 * 1000,
});
