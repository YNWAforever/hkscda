import {
  canRoleAccessAdminArea,
  type AdminAccessArea,
  type AdminRole,
} from "../../lib/admin/access";

export type SavedViewScreen =
  | "content"
  | "payments"
  | "animals-cat"
  | "animals-dog"
  | "animals-sponsor"
  | "volunteer-tasks"
  | "adoption-cases";

type SavedViewDefinition = {
  area: AdminAccessArea;
  baseHref: string;
  queryStorageKey?: string;
  params: Record<string, readonly string[] | RegExp>;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTENT_TYPES = ["all", "rescue_story", "event", "charity_market", "report"] as const;
const CONTENT_STATUSES = ["all", "draft", "published", "archived"] as const;
const CONTENT_DRAFT_STATES = ["draft", "copied", "sent_manually", "dismissed"] as const;
const PAYMENT_STATUSES = ["all", "pending", "succeeded", "failed", "refunded"] as const;
const PAYMENT_PROVIDERS = ["all", "stripe", "paypal", "cod", "fps", "payme", "manual"] as const;
const PAYMENT_SORTS = ["created_at", "received_at", "amount_cents"] as const;
const PAYMENT_DIRECTIONS = ["asc", "desc"] as const;
const PAYMENT_PAGE_SIZES = ["10", "25", "50", "100"] as const;
const ANIMAL_STATUSES = ["all", "available", "adopted", "fostered"] as const;
const ANIMAL_ATTENTION = ["any", "photo", "framing", "profile", "publish"] as const;
const ANIMAL_TYPES = ["all", "cat", "dog", "sponsor", "unknown"] as const;
const CASE_OWNERS = ["all", "mine", "unassigned"] as const;
const CASE_PAGE_SIZES = ["10", "25", "50"] as const;

const ANIMAL_PARAMS: SavedViewDefinition["params"] = {
  archived: ["true"],
  status: ANIMAL_STATUSES,
  missingPhoto: ["true"],
  combined: ["true"],
  attention: ANIMAL_ATTENTION,
};

export const SAVED_VIEW_DEFINITIONS: Record<SavedViewScreen, SavedViewDefinition> = {
  content: {
    area: "contentManagement",
    baseHref: "/admin/content",
    queryStorageKey: "admin-content",
    params: {
      type: CONTENT_TYPES,
      status: CONTENT_STATUSES,
      publishedFrom: DATE,
      publishedTo: DATE,
      map: ["on", "off"],
      hasUpdate: ["yes", "no"],
      draftState: CONTENT_DRAFT_STATES,
    },
  },
  payments: {
    area: "payments",
    baseHref: "/admin/payments?view=records",
    queryStorageKey: "admin-payments",
    params: {
      pstatus: PAYMENT_STATUSES,
      pprovider: PAYMENT_PROVIDERS,
      pfrom: DATE,
      pto: DATE,
      psort: PAYMENT_SORTS,
      pdir: PAYMENT_DIRECTIONS,
      psize: PAYMENT_PAGE_SIZES,
    },
  },
  "animals-cat": { area: "animals", baseHref: "/admin?section=cat", params: ANIMAL_PARAMS },
  "animals-dog": { area: "animals", baseHref: "/admin?section=dog", params: ANIMAL_PARAMS },
  "animals-sponsor": {
    area: "animals",
    baseHref: "/admin?section=sponsor",
    params: ANIMAL_PARAMS,
  },
  "volunteer-tasks": {
    area: "volunteerManagement",
    baseHref: "/admin/volunteers/tasks",
    queryStorageKey: "volunteer-tasks",
    params: { pending_scope: ["all", "upcoming", "overdue"] },
  },
  "adoption-cases": {
    area: "adoptionCases",
    baseHref: "/admin/applications",
    queryStorageKey: "adoption-cases",
    params: {
      owner: CASE_OWNERS,
      overdue: ["true"],
      status: UUID,
      animal: ANIMAL_TYPES,
      open: ["false"],
      pageSize: CASE_PAGE_SIZES,
    },
  },
};

export const SAVED_VIEW_SCREENS = Object.keys(SAVED_VIEW_DEFINITIONS) as SavedViewScreen[];

export function isSavedViewScreen(value: unknown): value is SavedViewScreen {
  return typeof value === "string" && Object.hasOwn(SAVED_VIEW_DEFINITIONS, value);
}

function allowedValue(rule: readonly string[] | RegExp, value: string) {
  return rule instanceof RegExp ? rule.test(value) : rule.includes(value);
}

/** Keep only non-sensitive, allow-listed filter values; search text and record ids never enter a preset. */
export function sanitizeSavedViewPreset(screen: SavedViewScreen, preset: string) {
  const definition = SAVED_VIEW_DEFINITIONS[screen];
  if (!definition) return "";
  const input = new URLSearchParams(preset);
  const safe = new URLSearchParams();
  for (const [key, value] of input) {
    const rule = definition.params[key];
    if (!rule || safe.has(key) || value.length > 80 || !allowedValue(rule, value)) continue;
    safe.set(key, value);
  }
  return safe.toString();
}

export function savedViewAllowedForRole(screen: SavedViewScreen, role: AdminRole) {
  return canRoleAccessAdminArea(role, SAVED_VIEW_DEFINITIONS[screen].area);
}

export function buildSavedViewHref(screen: SavedViewScreen, preset: string) {
  const base = SAVED_VIEW_DEFINITIONS[screen].baseHref;
  const safe = sanitizeSavedViewPreset(screen, preset);
  if (!safe) return base;
  return `${base}${base.includes("?") ? "&" : "?"}${safe}`;
}

export function clearSavedViewQuery(screen: SavedViewScreen) {
  if (typeof window === "undefined") return;
  const key = SAVED_VIEW_DEFINITIONS[screen].queryStorageKey;
  if (!key) return;
  try {
    window.sessionStorage.removeItem(`hkscda.admin.list.query.${key}`);
  } catch {
    // Clearing a convenience search is optional when storage is blocked.
  }
}

const PIN_STORAGE_PREFIX = "hkscda.admin.pinned-views";
const MAX_PINNED_VIEWS = 12;
export const PINNED_VIEWS_EVENT = "hkscda-admin-pinned-views";

export type PinnedView = {
  screen: SavedViewScreen;
  preset: string;
  pinnedAt: string;
};

export type PinnedViewStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function pinnedStorageKey(actorId: string) {
  return `${PIN_STORAGE_PREFIX}.${actorId}`;
}

function defaultPinnedStorage(): PinnedViewStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function storedPinnedViews(actorId: string, storage: PinnedViewStorage | null): PinnedView[] {
  if (!actorId || !storage) return [];
  try {
    const raw = storage.getItem(pinnedStorageKey(actorId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return [];
    const record = parsed as Record<string, unknown>;
    if (record.actorId !== actorId || !Array.isArray(record.views)) return [];
    const seen = new Set<SavedViewScreen>();
    const views: PinnedView[] = [];
    for (const item of record.views.slice(0, MAX_PINNED_VIEWS)) {
      if (!item || typeof item !== "object") continue;
      const candidate = item as Record<string, unknown>;
      if (
        !isSavedViewScreen(candidate.screen) ||
        typeof candidate.preset !== "string" ||
        typeof candidate.pinnedAt !== "string" ||
        seen.has(candidate.screen)
      )
        continue;
      seen.add(candidate.screen);
      views.push({
        screen: candidate.screen,
        preset: sanitizeSavedViewPreset(candidate.screen, candidate.preset),
        pinnedAt: candidate.pinnedAt,
      });
    }
    return views;
  } catch {
    return [];
  }
}

export function readPinnedViews(
  role: AdminRole,
  actorId: string,
  storage: PinnedViewStorage | null = defaultPinnedStorage(),
): PinnedView[] {
  return storedPinnedViews(actorId, storage).filter((view) =>
    savedViewAllowedForRole(view.screen, role),
  );
}

function notifyPinnedViewsChanged() {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  window.dispatchEvent(new Event(PINNED_VIEWS_EVENT));
}

export function writePinnedView(
  screen: SavedViewScreen,
  actorId: string,
  preset: string,
  options: { storage?: PinnedViewStorage | null; now?: number } = {},
) {
  const storage = options.storage === undefined ? defaultPinnedStorage() : options.storage;
  if (!actorId || !storage || !isSavedViewScreen(screen)) return false;
  const safe = sanitizeSavedViewPreset(screen, preset);
  if (safe.length > 4000) return false;
  const existing = storedPinnedViews(actorId, storage).filter((view) => view.screen !== screen);
  const views = [
    { screen, preset: safe, pinnedAt: new Date(options.now ?? Date.now()).toISOString() },
    ...existing,
  ].slice(0, MAX_PINNED_VIEWS);
  try {
    storage.setItem(pinnedStorageKey(actorId), JSON.stringify({ actorId, views }));
  } catch {
    return false;
  }
  notifyPinnedViewsChanged();
  return true;
}

export function removePinnedView(
  screen: SavedViewScreen,
  actorId: string,
  storage: PinnedViewStorage | null = defaultPinnedStorage(),
) {
  if (!actorId || !storage) return false;
  try {
    const views = storedPinnedViews(actorId, storage).filter((view) => view.screen !== screen);
    if (views.length === 0) storage.removeItem(pinnedStorageKey(actorId));
    else storage.setItem(pinnedStorageKey(actorId), JSON.stringify({ actorId, views }));
  } catch {
    return false;
  }
  notifyPinnedViewsChanged();
  return true;
}

export function isPinnedView(
  screen: SavedViewScreen,
  actorId: string,
  storage: PinnedViewStorage | null = defaultPinnedStorage(),
) {
  return storedPinnedViews(actorId, storage).some((view) => view.screen === screen);
}
