import { parseListPage, type ListRouteState } from "../../../lib/admin/useListQueryState";

export const CASE_PAGE_SIZE_OPTIONS = [10, 25, 50] as const;
const ANIMAL_TYPE_OPTIONS = ["all", "cat", "dog", "sponsor", "unknown"] as const;

export type CaseFilters = {
  owner: "all" | "mine" | "unassigned" | "user";
  ownerUser: string;
  overdue: boolean;
  statusId: string;
  animalType: string;
  openOnly: boolean;
  pageSize: (typeof CASE_PAGE_SIZE_OPTIONS)[number];
};

export const CASE_FILTER_DEFAULTS: CaseFilters = {
  owner: "all",
  ownerUser: "",
  overdue: false,
  statusId: "all",
  animalType: "all",
  openOnly: true,
  pageSize: 25,
};

const OWNER_USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CASE_ROUTE: ListRouteState<CaseFilters> = {
  key: "adoption-cases",
  read(params) {
    const status = params.get("status");
    const animal = params.get("animal");
    const size = Number(params.get("pageSize"));
    const owner = params.get("owner");
    const ownerUser = params.get("ownerUser");
    const ownerFilter: CaseFilters["owner"] =
      owner === "user" && ownerUser && OWNER_USER_ID.test(ownerUser)
        ? "user"
        : owner === "mine" || owner === "unassigned"
          ? owner
          : "all";
    return {
      filters: {
        owner: ownerFilter,
        ownerUser: ownerFilter === "user" ? (ownerUser ?? "") : "",
        overdue: params.get("overdue") === "true",
        statusId: status && /^[0-9a-f-]{36}$/i.test(status) ? status : "all",
        animalType: ANIMAL_TYPE_OPTIONS.includes(animal as (typeof ANIMAL_TYPE_OPTIONS)[number])
          ? animal!
          : "all",
        openOnly: params.get("open") !== "false",
        pageSize: CASE_PAGE_SIZE_OPTIONS.includes(size as CaseFilters["pageSize"])
          ? (size as CaseFilters["pageSize"])
          : 25,
      },
      page: parseListPage(params.get("page")),
    };
  },
  write(params, filters, page) {
    if (filters.owner === "all") params.delete("owner");
    else params.set("owner", filters.owner);
    if (filters.owner === "user" && filters.ownerUser) params.set("ownerUser", filters.ownerUser);
    else params.delete("ownerUser");
    if (filters.overdue) params.set("overdue", "true");
    else params.delete("overdue");
    if (filters.statusId === "all") params.delete("status");
    else params.set("status", filters.statusId);
    if (filters.animalType === "all") params.delete("animal");
    else params.set("animal", filters.animalType);
    if (filters.openOnly) params.delete("open");
    else params.set("open", "false");
    if (filters.pageSize === 25) params.delete("pageSize");
    else params.set("pageSize", String(filters.pageSize));
    if (page === 1) params.delete("page");
    else params.set("page", String(page));
  },
};
