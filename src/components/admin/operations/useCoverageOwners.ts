import { useQuery } from "@tanstack/react-query";

import type { AdminIdentity } from "../../../lib/admin/access";
import type {
  CoverageDomainKind,
  CoverageOwner,
} from "../../../lib/operations/teamCoverage.server";
import { teamCoverageQueryOptions } from "../../../lib/operations/teamCoverageQuery";

type CoverageAdmin =
  | Partial<Pick<AdminIdentity, "authUserId" | "role" | "status">>
  | null
  | undefined;

/**
 * Owner options for an allowlisted list filter, reused from the cached coverage query.
 * Tolerates a missing or older response shape so a filter control never crashes a list.
 */
export function useCoverageOwners(
  admin: CoverageAdmin,
  domain: CoverageDomainKind,
): CoverageOwner[] {
  const query = useQuery(teamCoverageQueryOptions(admin));
  const data = query.data as
    | {
        coverage?: {
          domains?: Array<{ domain?: string; owners?: CoverageOwner[] }>;
        };
      }
    | undefined;
  return data?.coverage?.domains?.find((entry) => entry.domain === domain)?.owners ?? [];
}
