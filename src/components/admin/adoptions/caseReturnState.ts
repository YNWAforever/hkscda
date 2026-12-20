import { parseListPage } from "../../../lib/admin/useListQueryState";
import { CASE_FILTER_DEFAULTS, CASE_ROUTE, type CaseFilters } from "./caseListRoute";

const CASE_FILTER_KEYS = [
  "owner",
  "status",
  "animal",
  "open",
  "overdue",
  "page",
  "pageSize",
] as const;
const TASK_FILTER_KEYS = ["due", "priority", "openOnly", "page"] as const;
const RECORD_KEYS = [...CASE_FILTER_KEYS, ...TASK_FILTER_KEYS, "backlog", "focus_queue"] as const;

export type CaseFocusOrigin = "unassigned" | "overdue";

export function caseFilterSearch(
  params: URLSearchParams,
): Record<string, string | number | boolean> {
  const { filters, page } = CASE_ROUTE.read(params, CASE_FILTER_DEFAULTS);
  const out = new URLSearchParams();
  CASE_ROUTE.write(out, filters, page);
  return Object.fromEntries(
    [...out].map(([key, value]) => [
      key,
      key === "page" || key === "pageSize"
        ? Number(value)
        : key === "overdue" || key === "open"
          ? value === "true"
          : value,
    ]),
  );
}

/** Preserves the originating list, saved query context and focus queue when opening a case. */
export function caseRecordHref(
  caseId: string,
  search: string,
  options: { guided?: boolean; focusQueue?: CaseFocusOrigin } = {},
): string {
  const input = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const params = new URLSearchParams();
  if (options.focusQueue === "unassigned") {
    for (const key of CASE_FILTER_KEYS) {
      const value = input.get(key);
      if (value !== null) params.set(key, value);
    }
    if (!params.has("owner")) params.set("owner", "unassigned");
    params.set("backlog", "case");
    params.set("focus_queue", "unassigned");
  } else if (options.focusQueue === "overdue") {
    for (const key of TASK_FILTER_KEYS) {
      const value = input.get(key);
      if (value !== null) params.set(key, value);
    }
    if (!params.has("due")) params.set("due", "overdue");
    params.set("backlog", "case");
    params.set("focus_queue", "overdue");
  } else {
    for (const key of RECORD_KEYS) {
      const value = input.get(key);
      if (value !== null) params.set(key, value);
    }
    if (input.get("backlog") === "case" && !params.has("focus_queue")) {
      if (input.get("owner") === "unassigned") params.set("focus_queue", "unassigned");
      else if (input.get("due") === "overdue") params.set("focus_queue", "overdue");
    }
  }
  if (options.guided) params.set("workflow", "case");
  else params.delete("workflow");
  const query = params.toString();
  return `/admin/applications/${encodeURIComponent(caseId)}${query ? `?${query}` : ""}`;
}

export function readCaseWorkflowReturn(search: string) {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const explicitFocus = params.get("focus_queue");
  const backlog = params.get("backlog") === "case";
  const inferredFocus =
    params.get("owner") === "unassigned"
      ? "unassigned"
      : params.get("due") === "overdue"
        ? "overdue"
        : null;
  const focusQueue: CaseFocusOrigin | null =
    backlog && (explicitFocus === "unassigned" || explicitFocus === "overdue")
      ? explicitFocus
      : backlog
        ? inferredFocus
        : explicitFocus === "unassigned" || explicitFocus === "overdue"
          ? explicitFocus
          : null;
  const hasFilterContext = [...CASE_FILTER_KEYS, ...TASK_FILTER_KEYS].some((key) =>
    params.has(key),
  );

  let filteredBase = "/admin/applications";
  const filteredParams = new URLSearchParams();
  if (focusQueue === "overdue" || params.get("due") === "overdue") {
    filteredBase = "/admin/coordinator/tasks";
    for (const key of TASK_FILTER_KEYS) {
      const value = params.get(key);
      if (value !== null) filteredParams.set(key, value);
    }
    if (!filteredParams.has("due")) filteredParams.set("due", "overdue");
  } else {
    const casePage = parseListPage(params.get("page"));
    const filters = CASE_ROUTE.read(params, CASE_FILTER_DEFAULTS);
    CASE_ROUTE.write(filteredParams, filters.filters, casePage);
    if (focusQueue === "unassigned" && !filteredParams.has("owner")) {
      filteredParams.set("owner", "unassigned");
    }
  }
  const filteredQuery = filteredParams.toString();
  const filteredHref = filteredBase + (filteredQuery ? `?${filteredQuery}` : "");
  const focusParams = new URLSearchParams(filteredParams);
  focusParams.set("backlog", "case");
  const focusHref = focusQueue ? filteredBase + `?${focusParams.toString()}` : null;
  return {
    focusQueue,
    hasFilterContext,
    filteredHref,
    focusHref,
    filteredSearch: caseFilterSearch(params) as Record<string, string | number | boolean>,
  };
}

export function guidedCaseReturnHref(caseId: string, search: string): string {
  return caseRecordHref(caseId, search, { guided: true });
}

export function fullCaseReturnHref(caseId: string, search: string): string {
  return caseRecordHref(caseId, search, { guided: false });
}

export type { CaseFilters };
