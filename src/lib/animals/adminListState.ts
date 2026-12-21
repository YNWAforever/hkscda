import type { Animal } from "../../types/animal";
import { filterAdminAnimals } from "./adminSearch";
import type { AdminAnimalSection } from "./adminCatalogue";

export const animalListDefaults = { q: "", archived: false, status: "all" as const, page: 1 };
export const animalListStatuses = ["all", "available", "adopted", "fostered"] as const;
export const animalAttentionFilters = ["any", "photo", "framing", "profile", "publish"] as const;
type AnimalAttentionFilter = (typeof animalAttentionFilters)[number];
const adminSections = ["cat", "dog", "sponsor", "applications", "payments"] as const;

export type AdminListSearch = {
  section: (typeof adminSections)[number];
  q: string;
  missingPhoto?: boolean;
  combined?: boolean;
  backlog?: "photo" | "media";
  attention?: AnimalAttentionFilter;
  archived: boolean;
  status: (typeof animalListStatuses)[number];
  page: number;
};

export type AnimalListState = Omit<AdminListSearch, "section">;
export type AnimalEditorSearch = Partial<AnimalListState> & { section?: AdminAnimalSection };

function record(input: unknown): Record<string, unknown> {
  return input && typeof input === "object" && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};
}

function booleanValue(value: unknown) {
  return value === true || value === "true";
}

export function parseAdminListSearch(input: unknown): AdminListSearch {
  const value = record(input);
  const parsedPage = typeof value.page === "string" ? Number(value.page) : value.page;
  const page =
    typeof parsedPage === "number" &&
    Number.isSafeInteger(parsedPage) &&
    parsedPage > 0 &&
    parsedPage <= Number.MAX_SAFE_INTEGER
      ? parsedPage
      : 1;
  const result: AdminListSearch = {
    section: adminSections.includes(value.section as never)
      ? (value.section as AdminListSearch["section"])
      : "cat",
    q: typeof value.q === "string" ? value.q.slice(0, 200) : "",
    archived: booleanValue(value.archived),
    status: animalListStatuses.includes(value.status as never)
      ? (value.status as AdminListSearch["status"])
      : "all",
    page,
  };
  if (value.missingPhoto === true || value.missingPhoto === "true") result.missingPhoto = true;
  else if (value.missingPhoto === false || value.missingPhoto === "false")
    result.missingPhoto = false;
  if (animalAttentionFilters.includes(value.attention as AnimalAttentionFilter))
    result.attention = value.attention as AnimalAttentionFilter;
  if (result.section === "cat" && result.missingPhoto && booleanValue(value.combined))
    result.combined = true;
  if (result.combined && value.backlog === "photo") result.backlog = "photo";
  if (result.section === "cat" && value.backlog === "media") result.backlog = "media";
  return result;
}

/** Compatibility object for tests and repositories that only need a parse method. */
export const adminListSearchSchema = { parse: parseAdminListSearch };

/** Keep the originating list in the URL so refresh and opening a new tab both preserve it. */
export function animalEditorSearch(search: Record<string, unknown>): AnimalEditorSearch {
  const { section } = search;
  if (section !== "cat" && section !== "dog" && section !== "sponsor") return {};
  const filters = parseAdminListSearch(search);
  return {
    section,
    ...(filters.q && { q: filters.q }),
    ...(filters.status !== "all" && { status: filters.status }),
    ...(filters.archived && { archived: true }),
    ...(filters.missingPhoto && { missingPhoto: true }),
    ...(filters.combined && { combined: true }),
    ...(filters.backlog && { backlog: filters.backlog }),
    ...(filters.attention && { attention: filters.attention }),
    ...(filters.page !== 1 && { page: filters.page }),
  };
}

/** Canonical list URL for the current animal editor filters, shared by the list and editor. */
export function animalEditorListHref(search: AnimalEditorSearch | undefined): string {
  const params = new URLSearchParams();
  if (search?.section) params.set("section", search.section);
  if (search?.q) params.set("q", search.q);
  if (search?.status && search.status !== "all") params.set("status", search.status);
  if (search?.archived) params.set("archived", "true");
  if (search?.missingPhoto) params.set("missingPhoto", "true");
  if (search?.combined) params.set("combined", "true");
  if (search?.backlog) params.set("backlog", search.backlog);
  if (search?.attention) params.set("attention", search.attention);
  if (search?.page && search.page > 1) params.set("page", String(search.page));
  const query = params.toString();
  return `/admin${query ? `?${query}` : ""}`;
}

export type AnimalTabMemory = Partial<Record<AdminAnimalSection, AnimalListState>>;
export function rememberAnimalTab(
  memory: AnimalTabMemory,
  section: AdminAnimalSection,
  state: AnimalListState,
): AnimalTabMemory {
  return {
    ...memory,
    [section]: {
      ...(state.missingPhoto && { missingPhoto: true }),
      ...(state.combined && { combined: true }),
      ...(state.attention && { attention: state.attention }),
      q: state.q,
      archived: state.archived,
      status: state.status,
      page: state.page,
    },
  };
}
export function updateAnimalListFilters(
  state: AnimalListState,
  filters: Partial<Omit<AnimalListState, "page">>,
): AnimalListState {
  return { ...state, ...filters, page: 1 };
}
export function getAnimalListPage(animals: Animal[], state: AnimalListState) {
  const filtered = filterAdminAnimals(animals, state.q, { includeArchived: state.archived }).filter(
    (animal) =>
      (state.status === "all" || animal.status === state.status) &&
      (!state.attention ||
        animal.attention?.some(
          (reason) => state.attention === "any" || reason === state.attention,
        )) &&
      (!state.missingPhoto || !animal.image_url),
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / 20));
  const page = Math.min(state.page, pageCount);
  return {
    rows: filtered.slice((page - 1) * 20, page * 20),
    filtered,
    total: filtered.length,
    page,
    pageCount,
  };
}
