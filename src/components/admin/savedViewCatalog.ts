import {
  canRoleAccessAdminArea,
  type AdminAccessArea,
  type AdminRole,
} from "../../lib/admin/access";

export type SavedViewScreen =
  | "content"
  | "content-review"
  | "payments"
  | "animals-cat"
  | "animals-dog"
  | "animals-sponsor"
  | "volunteer-tasks"
  | "adoption-cases"
  | "supporters"
  | "coordinator-animals"
  | "coordinator-adopters"
  | "coordinator-tasks"
  | "sponsorship-pledges";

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
const PAYMENT_PROVIDERS = [
  "all",
  "stripe",
  "paypal",
  "cod",
  "soepay",
  "fps",
  "payme",
  "manual",
] as const;
const PAYMENT_SORTS = ["created_at", "received_at", "amount_cents"] as const;
const PAYMENT_DIRECTIONS = ["asc", "desc"] as const;
const PAYMENT_PAGE_SIZES = ["10", "25", "50", "100"] as const;
const ANIMAL_STATUSES = ["all", "available", "adopted", "fostered"] as const;
const ANIMAL_ATTENTION = ["any", "photo", "profile", "publish"] as const;
const ANIMAL_TYPES = ["all", "cat", "dog", "sponsor", "unknown"] as const;
const CASE_OWNERS = ["all", "mine", "unassigned", "user"] as const;
const OWNER_FILTERS = ["all", "unassigned", "user"] as const;
const CASE_PAGE_SIZES = ["10", "25", "50"] as const;
const SUPPORTER_ROLES = ["donor", "adopter", "volunteer", "foster"] as const;
const PIPELINE_PAGE_SIZES = ["10", "25", "50"] as const;
const POSITION_ID = /^(all|none|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const PLEDGE_STATUSES = [
  "all",
  "pending_payment",
  "provisional",
  "active",
  "needs_followup",
  "cancelled",
] as const;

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
  "content-review": {
    area: "contentManagement",
    baseHref: "/admin/content",
    params: {
      review_kind: ["content", "animal"],
      review_quality: ["all", "demo", "expired", "missing_source"],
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
      ownerUser: UUID,
      overdue: ["true"],
      status: UUID,
      animal: ANIMAL_TYPES,
      open: ["false"],
      pageSize: CASE_PAGE_SIZES,
    },
  },
  supporters: {
    area: "supporters",
    baseHref: "/admin/supporters",
    queryStorageKey: "supporters",
    params: { role: SUPPORTER_ROLES, owner: OWNER_FILTERS, ownerUser: UUID },
  },
  "coordinator-animals": {
    area: "animals",
    baseHref: "/admin/coordinator/animals",
    queryStorageKey: "coordinator-animals",
    params: {
      status: ANIMAL_STATUSES,
      type: ["all", "cat", "dog", "sponsor"],
      adoptable: ["all", "adoptable", "not_adoptable"],
      supportPool: ["all", "inside", "outside"],
      positionId: POSITION_ID,
      groupBy: ["status", "position"],
      pageSize: PIPELINE_PAGE_SIZES,
    },
  },
  "coordinator-adopters": {
    area: "adopters",
    baseHref: "/admin/coordinator/adopters",
    queryStorageKey: "coordinator-adopters",
    params: {
      blacklisted: ["all", "yes", "no"],
      hasOpenCases: ["true"],
      hasOpenTasks: ["true"],
      pageSize: PIPELINE_PAGE_SIZES,
    },
  },
  "coordinator-tasks": {
    area: "coordinatorTasks",
    baseHref: "/admin/coordinator/tasks",
    queryStorageKey: "coordinator-tasks",
    params: {
      due: ["all", "overdue", "today", "upcoming", "none"],
      priority: ["all", "urgent", "high", "normal", "low"],
      openOnly: ["false"],
    },
  },
  "sponsorship-pledges": {
    area: "sponsorshipRead",
    baseHref: "/admin/sponsorships",
    queryStorageKey: "sponsorship-pledges",
    params: {
      status: PLEDGE_STATUSES,
      proof: ["all", "pending"],
      owner: OWNER_FILTERS,
      ownerUser: UUID,
      pageSize: PIPELINE_PAGE_SIZES,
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
const MAX_PINNED_VIEWS = 20;
const MAX_PINNED_PER_SCREEN = 5;
export const PINNED_VIEWS_EVENT = "hkscda-admin-pinned-views";

export type PinnedView = {
  id: string;
  screen: SavedViewScreen;
  preset: string;
  name: string | null;
  isDefault: boolean;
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
    const seenIds = new Set<string>();
    const perScreen = new Map<SavedViewScreen, number>();
    const views: PinnedView[] = [];
    for (const item of record.views.slice(0, MAX_PINNED_VIEWS)) {
      if (!item || typeof item !== "object") continue;
      const candidate = item as Record<string, unknown>;
      if (
        !isSavedViewScreen(candidate.screen) ||
        typeof candidate.preset !== "string" ||
        typeof candidate.pinnedAt !== "string"
      )
        continue;
      const safePreset = sanitizeSavedViewPreset(candidate.screen, candidate.preset);
      const id =
        typeof candidate.id === "string" && candidate.id.trim()
          ? candidate.id.trim().slice(0, 320)
          : pinnedViewId(candidate.screen, safePreset);
      if (!id || seenIds.has(id)) continue;
      const screenCount = perScreen.get(candidate.screen) ?? 0;
      if (screenCount >= MAX_PINNED_PER_SCREEN) continue;
      seenIds.add(id);
      perScreen.set(candidate.screen, screenCount + 1);
      views.push({
        id,
        screen: candidate.screen,
        preset: safePreset,
        name:
          typeof candidate.name === "string" && candidate.name.trim()
            ? candidate.name.trim().slice(0, 80)
            : null,
        isDefault: candidate.isDefault === true,
        pinnedAt: candidate.pinnedAt,
      });
    }
    return normalizeDefaults(views);
  } catch {
    return [];
  }
}

function canonicalPreset(screen: SavedViewScreen, preset: string) {
  return [...new URLSearchParams(sanitizeSavedViewPreset(screen, preset))]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
}

function pinnedViewId(screen: SavedViewScreen, preset: string) {
  return `${screen}:${canonicalPreset(screen, preset) || "default"}`;
}

function normalizeDefaults(views: PinnedView[]) {
  const defaults = new Set<SavedViewScreen>();
  const normalized = views.map((view) => {
    const copy = { ...view };
    const isDefault = view.isDefault && !defaults.has(view.screen);
    if (isDefault) defaults.add(view.screen);
    copy.isDefault = isDefault;
    return copy;
  });
  for (const view of normalized) {
    if (defaults.has(view.screen)) continue;
    defaults.add(view.screen);
    view.isDefault = true;
  }
  return normalized;
}

function persistPinnedViews(actorId: string, storage: PinnedViewStorage, views: PinnedView[]) {
  try {
    if (views.length === 0) storage.removeItem(pinnedStorageKey(actorId));
    else storage.setItem(pinnedStorageKey(actorId), JSON.stringify({ actorId, views }));
  } catch {
    return false;
  }
  notifyPinnedViewsChanged();
  return true;
}

export function readPinnedViews(
  role: AdminRole,
  actorId: string,
  storage: PinnedViewStorage | null = defaultPinnedStorage(),
): PinnedView[] {
  return normalizeDefaults(
    storedPinnedViews(actorId, storage).filter((view) =>
      savedViewAllowedForRole(view.screen, role),
    ),
  );
}

/** Actor-scoped pins without a role filter, for controls that already sit on an allowed screen. */
export function readActorPinnedViews(
  actorId: string,
  storage: PinnedViewStorage | null = defaultPinnedStorage(),
): PinnedView[] {
  return storedPinnedViews(actorId, storage);
}

function notifyPinnedViewsChanged() {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  window.dispatchEvent(new Event(PINNED_VIEWS_EVENT));
}

export function pinView(
  screen: SavedViewScreen,
  actorId: string,
  preset: string,
  options: { storage?: PinnedViewStorage | null; now?: number } = {},
): PinnedView | null {
  const storage = options.storage === undefined ? defaultPinnedStorage() : options.storage;
  if (!actorId || !storage || !isSavedViewScreen(screen)) return null;
  const safe = sanitizeSavedViewPreset(screen, preset);
  if (safe.length > 4000) return null;
  const existing = storedPinnedViews(actorId, storage);
  const id = pinnedViewId(screen, safe);
  const pinnedAt = new Date(options.now ?? Date.now()).toISOString();
  const current = existing.find((view) => view.id === id);
  if (current) {
    const updated = { ...current, pinnedAt };
    const views = existing.map((view) => (view.id === id ? updated : view));
    return persistPinnedViews(actorId, storage, views) ? updated : null;
  }
  if (
    existing.length >= MAX_PINNED_VIEWS ||
    existing.filter((view) => view.screen === screen).length >= MAX_PINNED_PER_SCREEN
  ) {
    return null;
  }
  const view: PinnedView = {
    id,
    screen,
    preset: safe,
    name: null,
    isDefault: !existing.some((candidate) => candidate.screen === screen && candidate.isDefault),
    pinnedAt,
  };
  return persistPinnedViews(actorId, storage, [view, ...existing]) ? view : null;
}

export function writePinnedView(
  screen: SavedViewScreen,
  actorId: string,
  preset: string,
  options: { storage?: PinnedViewStorage | null; now?: number } = {},
) {
  return pinView(screen, actorId, preset, options) !== null;
}

export function removePinnedView(
  viewId: string,
  actorId: string,
  storage: PinnedViewStorage | null = defaultPinnedStorage(),
) {
  if (!actorId || !storage) return false;
  const existing = storedPinnedViews(actorId, storage);
  const views = existing.filter((view) =>
    view.id === viewId ? false : isSavedViewScreen(viewId) ? view.screen !== viewId : true,
  );
  if (views.length === existing.length) return false;
  return persistPinnedViews(actorId, storage, views);
}

export function renamePinnedView(
  viewId: string,
  name: string,
  actorId: string,
  storage: PinnedViewStorage | null = defaultPinnedStorage(),
) {
  if (!actorId || !storage) return false;
  const existing = storedPinnedViews(actorId, storage);
  if (!existing.some((view) => view.id === viewId)) return false;
  const clean = name.trim().slice(0, 80) || null;
  const views = existing.map((view) => (view.id === viewId ? { ...view, name: clean } : view));
  return persistPinnedViews(actorId, storage, views);
}

export function setDefaultPinnedView(
  viewId: string,
  actorId: string,
  storage: PinnedViewStorage | null = defaultPinnedStorage(),
) {
  if (!actorId || !storage) return false;
  const existing = storedPinnedViews(actorId, storage);
  const target = existing.find((view) => view.id === viewId);
  if (!target) return false;
  const views = existing.map((view) =>
    view.screen === target.screen ? { ...view, isDefault: view.id === viewId } : view,
  );
  return persistPinnedViews(actorId, storage, normalizeDefaults(views));
}

export function movePinnedView(
  viewId: string,
  direction: "up" | "down",
  actorId: string,
  storage: PinnedViewStorage | null = defaultPinnedStorage(),
) {
  if (!actorId || !storage) return false;
  const views = [...storedPinnedViews(actorId, storage)];
  const index = views.findIndex((view) => view.id === viewId);
  if (index < 0) return false;
  const screen = views[index].screen;
  let target = -1;
  if (direction === "up") {
    for (let cursor = index - 1; cursor >= 0; cursor--) {
      if (views[cursor].screen === screen) {
        target = cursor;
        break;
      }
    }
  } else {
    for (let cursor = index + 1; cursor < views.length; cursor++) {
      if (views[cursor].screen === screen) {
        target = cursor;
        break;
      }
    }
  }
  if (target < 0) return false;
  [views[index], views[target]] = [views[target], views[index]];
  return persistPinnedViews(actorId, storage, views);
}

export function pinnedViewsForScreen(screen: SavedViewScreen, views: readonly PinnedView[]) {
  return views.filter((view) => view.screen === screen);
}

export function defaultPinnedView(screen: SavedViewScreen, views: readonly PinnedView[]) {
  return (
    views.find((view) => view.screen === screen && view.isDefault) ??
    views.find((view) => view.screen === screen) ??
    null
  );
}

export function findPinnedView(
  screen: SavedViewScreen,
  preset: string,
  actorId: string,
  storage: PinnedViewStorage | null = defaultPinnedStorage(),
) {
  const id = pinnedViewId(screen, preset);
  return storedPinnedViews(actorId, storage).find((view) => view.id === id) ?? null;
}

export function isPinnedView(
  screen: SavedViewScreen,
  actorId: string,
  presetOrStorage?: string | PinnedViewStorage | null,
  storage?: PinnedViewStorage | null,
) {
  const preset = typeof presetOrStorage === "string" ? presetOrStorage : undefined;
  const selectedStorage =
    typeof presetOrStorage === "string"
      ? storage
      : presetOrStorage === undefined
        ? undefined
        : presetOrStorage;
  const views = storedPinnedViews(
    actorId,
    selectedStorage === undefined ? defaultPinnedStorage() : selectedStorage,
  );
  if (preset === undefined) return views.some((view) => view.screen === screen);
  const id = pinnedViewId(screen, preset);
  return views.some((view) => view.id === id);
}
