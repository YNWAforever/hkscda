import { parseListPage, type ListRouteState } from "../../../lib/admin/useListQueryState";
import type {
  ContentStatus,
  ContentType,
  NotificationDraftStatus,
} from "../../../lib/content/types";

export const contentTypeOptions: Array<ContentType | "all"> = [
  "all",
  "rescue_story",
  "event",
  "charity_market",
  "report",
];

export const contentStatusOptions: Array<ContentStatus | "all"> = [
  "all",
  "draft",
  "published",
  "archived",
];

export type ContentFilters = {
  type: ContentType | "all";
  status: ContentStatus | "all";
  rescueRegion: string;
  publishedFrom: string;
  publishedTo: string;
  mapVisibility: "all" | "on" | "off";
  hasUpdate: "all" | "yes" | "no";
  draftState: "all" | NotificationDraftStatus;
};

export const DEFAULT_FILTERS: ContentFilters = {
  type: "all",
  status: "all",
  rescueRegion: "",
  publishedFrom: "",
  publishedTo: "",
  mapVisibility: "all",
  hasUpdate: "all",
  draftState: "all",
};

export const CONTENT_ROUTE: ListRouteState<ContentFilters> = {
  key: "admin-content",
  read(params, defaults) {
    const type = params.get("type");
    const status = params.get("status");
    const map = params.get("map");
    const update = params.get("hasUpdate");
    const draft = params.get("draftState");
    const date = (value: string | null) =>
      value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
    return {
      filters: {
        ...defaults,
        type: contentTypeOptions.includes(type as ContentType) ? (type as ContentType) : "all",
        status: contentStatusOptions.includes(status as ContentStatus)
          ? (status as ContentStatus)
          : "all",
        publishedFrom: date(params.get("publishedFrom")),
        publishedTo: date(params.get("publishedTo")),
        mapVisibility: map === "on" || map === "off" ? map : "all",
        hasUpdate: update === "yes" || update === "no" ? update : "all",
        draftState:
          draft === "draft" ||
          draft === "copied" ||
          draft === "sent_manually" ||
          draft === "dismissed"
            ? draft
            : "all",
      },
      page: parseListPage(params.get("page")),
    };
  },
  write(params, filters, page) {
    for (const [key, value] of [
      ["type", filters.type],
      ["status", filters.status],
      ["publishedFrom", filters.publishedFrom],
      ["publishedTo", filters.publishedTo],
      ["map", filters.mapVisibility],
      ["hasUpdate", filters.hasUpdate],
      ["draftState", filters.draftState],
    ] as const) {
      if (!value || value === "all") params.delete(key);
      else params.set(key, value);
    }
    if (page === 1) params.delete("page");
    else params.set("page", String(page));
    params.delete("rescueRegion");
  },
};

export type ContentListSearch = Partial<
  Record<
    | "type"
    | "status"
    | "publishedFrom"
    | "publishedTo"
    | "map"
    | "hasUpdate"
    | "draftState"
    | "quality",
    string
  >
> & {
  page?: number;
  qualityPage?: number;
  backlog?: "content" | "draft";
  review_kind?: "content" | "animal";
  review_quality?: "all" | "demo" | "expired" | "missing_source";
};

export function isContentBacklog(search: ContentListSearch) {
  return (
    (search.quality === "expired" || search.quality === "scheduled") && search.backlog === "content"
  );
}

export function isContentDraftBacklog(search: ContentListSearch) {
  return search.status === "draft" && search.backlog === "draft";
}

export function isContentTimingReview(quality: unknown): quality is "expired" | "scheduled" {
  return quality === "expired" || quality === "scheduled";
}

export const timingReviewTargets = {
  preview: "content-public-preview",
  update: "content-panel-basic",
  reschedule: "content-publication-schedule",
  archive: "content-archive-review",
} as const;

export function contentListSearch(
  filters: ContentFilters,
  page: number,
  quality?: string | null,
  qualityPage = 1,
  backlog?: string | null,
): ContentListSearch {
  const params = new URLSearchParams();
  CONTENT_ROUTE.write(params, filters, 1);
  const search: ContentListSearch = Object.fromEntries(params);
  if (page > 1) search.page = page;
  if (quality === "demo" || isContentTimingReview(quality) || quality === "missing_source") {
    search.quality = quality;
    if (qualityPage > 1) search.qualityPage = qualityPage;
  }
  if ((quality === "expired" || quality === "scheduled") && backlog === "content") {
    search.backlog = "content";
  } else if (filters.status === "draft" && backlog === "draft") {
    search.backlog = "draft";
  }
  return search;
}

export function parseContentListSearch(search: Record<string, unknown>): ContentListSearch {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (
      typeof value === "string" ||
      ((key === "page" || key === "qualityPage") && typeof value === "number")
    )
      params.set(key, String(value));
  }
  const { filters, page } = CONTENT_ROUTE.read(params, DEFAULT_FILTERS);
  const result = contentListSearch(
    filters,
    page,
    params.get("quality"),
    parseListPage(params.get("qualityPage")),
    params.get("backlog"),
  );
  const reviewKind = params.get("review_kind");
  if (reviewKind === "content" || reviewKind === "animal") result.review_kind = reviewKind;
  const reviewQuality = params.get("review_quality");
  if (
    reviewQuality === "all" ||
    reviewQuality === "demo" ||
    reviewQuality === "expired" ||
    reviewQuality === "missing_source"
  ) {
    result.review_quality = reviewQuality;
  }
  return result;
}

/** Serializes the canonical content-list search back to a shareable query string. */
export function contentSearchQuery(search: ContentListSearch): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Keeps every list filter, page and saved-view parameter; removes only the focus switch. */
export function contentBacklogHrefs(search: ContentListSearch): {
  focusHref: string;
  filteredHref: string;
} {
  const params = new URLSearchParams(contentSearchQuery(search).replace(/^\?/, ""));
  const filteredParams = new URLSearchParams(params);
  filteredParams.delete("backlog");
  const focusQuery = params.toString();
  const filteredQuery = filteredParams.toString();
  return {
    focusHref: "/admin/content" + (focusQuery ? `?${focusQuery}` : ""),
    filteredHref: "/admin/content" + (filteredQuery ? `?${filteredQuery}` : ""),
  };
}
