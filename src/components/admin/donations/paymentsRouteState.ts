import { parseListPage, type ListRouteState } from "../../../lib/admin/useListQueryState";
import {
  PAYMENT_RECONCILE_PAGE_SIZE,
  paymentPageSizes,
  paymentProviders,
  paymentSortDirections,
  paymentSorts,
  paymentStatuses,
  type PaymentFilters,
  type PaymentProvider,
  type PaymentSort,
  type PaymentSortDirection,
  type PaymentStatus,
} from "../../../lib/donations/adminPayments";

export type PaymentUiFilters = Omit<PaymentFilters, "search"> & { pageSize: number };

export const PAYMENT_FILTER_DEFAULTS: PaymentUiFilters = {
  status: "all",
  provider: "all",
  createdFrom: "",
  createdTo: "",
  sort: "created_at",
  direction: "desc",
  pageSize: PAYMENT_RECONCILE_PAGE_SIZE,
};

const PAYMENT_STATUS_VALUES: Array<PaymentStatus | "all"> = ["all", ...paymentStatuses];
const PAYMENT_PROVIDER_VALUES: Array<PaymentProvider | "all"> = ["all", ...paymentProviders];
const PAYMENT_SORT_VALUES: PaymentSort[] = [...paymentSorts];
const PAYMENT_DIRECTION_VALUES: PaymentSortDirection[] = [...paymentSortDirections];
const PAYMENT_PAGE_SIZE_VALUES: number[] = [...paymentPageSizes];

const DATE_VALUE = /^\d{4}-\d{2}-\d{2}$/;

function dateValue(value: string | null) {
  return value && DATE_VALUE.test(value) ? value : "";
}

/**
 * Payment filters, sorting and paging live in the URL so refresh, browser history and shared
 * links preserve the treasurer's view. The free-text search is intentionally excluded: it can
 * contain donor details and stays in this tab's session storage only.
 */
export const PAYMENTS_ROUTE: ListRouteState<PaymentUiFilters> = {
  key: "admin-payments",
  read(params, defaults) {
    const status = params.get("pstatus");
    const provider = params.get("pprovider");
    const sort = params.get("psort");
    const direction = params.get("pdir");
    const pageSize = Number(params.get("psize"));
    return {
      filters: {
        status: PAYMENT_STATUS_VALUES.includes(status as PaymentStatus | "all")
          ? (status as PaymentStatus | "all")
          : defaults.status,
        provider: PAYMENT_PROVIDER_VALUES.includes(provider as PaymentProvider | "all")
          ? (provider as PaymentProvider | "all")
          : defaults.provider,
        createdFrom: dateValue(params.get("pfrom")),
        createdTo: dateValue(params.get("pto")),
        sort: PAYMENT_SORT_VALUES.includes(sort as PaymentSort)
          ? (sort as PaymentSort)
          : defaults.sort,
        direction: PAYMENT_DIRECTION_VALUES.includes(direction as PaymentSortDirection)
          ? (direction as PaymentSortDirection)
          : defaults.direction,
        pageSize: PAYMENT_PAGE_SIZE_VALUES.includes(pageSize) ? pageSize : defaults.pageSize,
      },
      page: parseListPage(params.get("ppage")),
    };
  },
  write(params, filters, page) {
    // Clean up animal-list defaults that may have been copied onto a payments link.
    for (const key of ["q", "archived", "status", "page", "missingPhoto"]) params.delete(key);
    for (const [key, value, fallback] of [
      ["pstatus", filters.status, "all"],
      ["pprovider", filters.provider, "all"],
      ["pfrom", filters.createdFrom, ""],
      ["pto", filters.createdTo, ""],
      ["psort", filters.sort, "created_at"],
      ["pdir", filters.direction, "desc"],
      ["psize", String(filters.pageSize), String(PAYMENT_RECONCILE_PAGE_SIZE)],
    ] as const) {
      if (!value || value === fallback) params.delete(key);
      else params.set(key, value);
    }
    if (page <= 1) params.delete("ppage");
    else params.set("ppage", String(page));
  },
};
