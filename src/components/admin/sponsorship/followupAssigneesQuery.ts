import { queryOptions } from "@tanstack/react-query";

import { fetchAdminJson } from "../../../lib/admin/http";
import type { FollowupAssignee } from "../../../lib/sponsorshipAdmin/followupAssignment.server";

export type FollowupAssigneesResponse = { assignees: FollowupAssignee[] };

export const sponsorshipFollowupAssigneesQuery = queryOptions({
  queryKey: ["sponsorship-followup-assignees"] as const,
  queryFn: ({ signal }) =>
    fetchAdminJson<FollowupAssigneesResponse>("/api/admin/sponsorships/followup-assignees", {
      signal,
    }),
  staleTime: 60_000,
});
