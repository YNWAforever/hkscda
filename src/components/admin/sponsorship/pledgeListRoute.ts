import { parseListPage, type ListRouteState } from "../../../lib/admin/useListQueryState";
import type { PledgeStatus } from "../../../lib/sponsorshipAdmin/types";

export const PAGE_SIZE_OPTIONS = [10, 25, 50] as const;

export type PledgeFilters = {
  status: PledgeStatus | "all";
  proof: "all" | "pending";
  owner: "all" | "unassigned" | "user";
  ownerUser: string;
  pageSize: (typeof PAGE_SIZE_OPTIONS)[number];
};
export const PLEDGE_STATUSES: Array<PledgeStatus | "all"> = [
  "all",
  "pending_payment",
  "provisional",
  "active",
  "needs_followup",
  "cancelled",
];
export const PLEDGE_ROUTE: ListRouteState<PledgeFilters> = {
  key: "sponsorship-pledges",
  read(params) {
    const status = params.get("status");
    const size = Number(params.get("pageSize"));
    const owner = params.get("owner");
    const ownerUser = params.get("ownerUser");
    const ownerFilter: PledgeFilters["owner"] =
      owner === "user" && ownerUser && /^[0-9a-f-]{36}$/i.test(ownerUser)
        ? "user"
        : owner === "unassigned"
          ? "unassigned"
          : "all";
    return {
      filters: {
        status: PLEDGE_STATUSES.includes(status as PledgeStatus) ? (status as PledgeStatus) : "all",
        proof: params.get("proof") === "pending" ? "pending" : "all",
        owner: ownerFilter,
        ownerUser: ownerFilter === "user" ? (ownerUser ?? "") : "",
        pageSize: PAGE_SIZE_OPTIONS.includes(size as PledgeFilters["pageSize"])
          ? (size as PledgeFilters["pageSize"])
          : 25,
      },
      page: parseListPage(params.get("page")),
    };
  },
  write(params, filters, page) {
    if (filters.status === "all") params.delete("status");
    else params.set("status", filters.status);
    if (filters.proof === "all") params.delete("proof");
    else params.set("proof", filters.proof);
    if (filters.owner === "all") params.delete("owner");
    else params.set("owner", filters.owner);
    if (filters.owner === "user" && filters.ownerUser) params.set("ownerUser", filters.ownerUser);
    else params.delete("ownerUser");
    if (filters.pageSize === 25) params.delete("pageSize");
    else params.set("pageSize", String(filters.pageSize));
    if (page === 1) params.delete("page");
    else params.set("page", String(page));
  },
};
