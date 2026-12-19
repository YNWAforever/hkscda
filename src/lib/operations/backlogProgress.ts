import type { AdminRole } from "../admin/access";
import type { TaskKey } from "./taskCardText";

export type BacklogKey =
  | "content-expired"
  | "content-scheduled"
  | "content-drafts"
  | "photo-missing"
  | "case-unassigned"
  | "case-overdue"
  | "payment-manual"
  | "volunteer-pending"
  | "media-failed"
  | "sponsorship-proof";

type BacklogTarget = {
  href: string;
  roles: readonly AdminRole[];
};

export const BACKLOG_TARGETS: Record<BacklogKey, BacklogTarget> = {
  "content-expired": {
    href: "/admin/content?quality=expired&backlog=content",
    roles: ["admin", "staff"],
  },
  "content-scheduled": {
    href: "/admin/content?quality=scheduled&backlog=content",
    roles: ["admin", "staff"],
  },
  "content-drafts": {
    href: "/admin/content?status=draft&backlog=draft",
    roles: ["admin", "staff"],
  },
  "photo-missing": {
    href: "/admin?section=cat&missingPhoto=true&combined=true&backlog=photo",
    roles: ["admin", "staff"],
  },
  "case-unassigned": {
    href: "/admin/applications?owner=unassigned&backlog=case",
    roles: ["admin", "staff"],
  },
  "case-overdue": {
    href: "/admin/coordinator/tasks?due=overdue&backlog=case",
    roles: ["admin", "staff"],
  },
  "payment-manual": {
    href: "/admin/payments?backlog=payment",
    roles: ["admin", "treasurer"],
  },
  "volunteer-pending": {
    href: "/admin/volunteers/tasks?pending_scope=all&backlog=volunteer",
    roles: ["admin", "staff"],
  },
  "media-failed": {
    href: "/admin?section=cat&backlog=media#media-repairs",
    roles: ["admin"],
  },
  "sponsorship-proof": {
    href: "/admin/sponsorships?proof=pending&backlog=proof",
    roles: ["admin", "treasurer"],
  },
};

/** Task overview cards that have a one-at-a-time backlog focus flow. */
export const BACKLOG_FOR_TASK_KEY: Partial<Record<TaskKey, BacklogKey>> = {
  adoption_unassigned: "case-unassigned",
  followup_overdue: "case-overdue",
  content_expired: "content-expired",
  content_drafts: "content-drafts",
  animal_missing_photo: "photo-missing",
  payment_pending: "payment-manual",
  volunteer_pending: "volunteer-pending",
  media_failed: "media-failed",
  sponsorship_proof_pending: "sponsorship-proof",
};

export const BACKLOG_PROGRESS_STORAGE_KEY = "hkscda.admin.backlog-progress";

export type BacklogProgress = {
  key: BacklogKey;
  href: string;
  updatedAt: string;
  skipped: string[];
};

type QueueProgress = {
  updatedAt: string;
  skipped: string[];
};

type StoredProgress = {
  actorId: string;
  lastKey: BacklogKey;
  updatedAt: string;
  queues: Partial<Record<BacklogKey, QueueProgress>>;
};

type BacklogStorage = Pick<Storage, "getItem" | "setItem">;

function isBacklogKey(value: unknown): value is BacklogKey {
  return typeof value === "string" && Object.hasOwn(BACKLOG_TARGETS, value);
}

function storageKey(actorId: string) {
  return `${BACKLOG_PROGRESS_STORAGE_KEY}.${actorId}`;
}

function defaultStorage(): BacklogStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function skippedIds(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((id): id is string => typeof id === "string").slice(-100)
    : [];
}

function readStored(storage: BacklogStorage | null, actorId: string): StoredProgress | null {
  if (!storage || !actorId) return null;
  try {
    const raw = storage.getItem(storageKey(actorId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as Record<string, unknown>;
    if (record.actorId !== actorId || !isBacklogKey(record.lastKey)) return null;
    if (
      typeof record.updatedAt !== "string" ||
      !record.queues ||
      typeof record.queues !== "object"
    ) {
      return null;
    }
    const queues: StoredProgress["queues"] = {};
    for (const [key, value] of Object.entries(record.queues as Record<string, unknown>)) {
      if (!isBacklogKey(key) || !value || typeof value !== "object") continue;
      const queue = value as Record<string, unknown>;
      if (typeof queue.updatedAt !== "string") continue;
      queues[key] = { updatedAt: queue.updatedAt, skipped: skippedIds(queue.skipped) };
    }
    return {
      actorId,
      lastKey: record.lastKey,
      updatedAt: record.updatedAt,
      queues,
    };
  } catch {
    return null;
  }
}

/** The last backlog this actor reviewed, when their role may open it. */
export function readBacklogProgress(
  role: AdminRole,
  actorId: string,
  storage: BacklogStorage | null = defaultStorage(),
): BacklogProgress | null {
  const stored = readStored(storage, actorId);
  if (!stored || !BACKLOG_TARGETS[stored.lastKey].roles.includes(role)) return null;
  const queue = stored.queues[stored.lastKey];
  return {
    key: stored.lastKey,
    href: BACKLOG_TARGETS[stored.lastKey].href,
    updatedAt: queue?.updatedAt ?? stored.updatedAt,
    skipped: queue?.skipped ?? [],
  };
}

/** Skipped item ids for a specific backlog, so a return continues after items already skipped. */
export function readBacklogSkipped(
  key: BacklogKey,
  actorId: string,
  storage: BacklogStorage | null = defaultStorage(),
): string[] {
  return readStored(storage, actorId)?.queues[key]?.skipped ?? [];
}

export function rememberBacklogProgress(
  key: BacklogKey,
  options: {
    actorId?: string;
    skipped?: readonly string[];
    now?: number;
    storage?: BacklogStorage | null;
  } = {},
) {
  if (!options.actorId) return;
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  if (!storage) return;
  const updatedAt = new Date(options.now ?? Date.now()).toISOString();
  const existing = readStored(storage, options.actorId) ?? {
    actorId: options.actorId,
    lastKey: key,
    updatedAt,
    queues: {},
  };
  existing.lastKey = key;
  existing.updatedAt = updatedAt;
  existing.queues[key] = {
    updatedAt,
    skipped: [...(options.skipped ?? existing.queues[key]?.skipped ?? [])]
      .filter(Boolean)
      .slice(-100),
  };
  try {
    storage.setItem(storageKey(options.actorId), JSON.stringify(existing));
  } catch {
    return;
  }
}

/** Clears skipped ids for one queue without forgetting the actor's other queues. */
export function clearBacklogSkips(
  key: BacklogKey,
  options: { actorId: string; now?: number; storage?: BacklogStorage | null },
) {
  rememberBacklogProgress(key, { ...options, skipped: [] });
}
