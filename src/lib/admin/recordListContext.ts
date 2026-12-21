import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { adminIdentityQueryOptions } from "./identity";

export type RecordListKey = "animals" | "supporters" | "content";

export type RecordListReturn = {
  href: string;
  nextId: string | null;
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem"> &
  Partial<Pick<Storage, "key" | "length">>;

type RecordListSnapshot = {
  href: string;
  ids: string[];
  activeId: string;
};

type ListOrigin = {
  pathname: string;
  params: readonly string[];
};

const STORAGE_PREFIX = "hkscda.admin.record-list.v2.";
const LIST_ORIGIN = "http://list.invalid";
const memory = new Map<string, RecordListSnapshot>();

const LIST_ORIGINS: Record<RecordListKey, ListOrigin> = {
  animals: {
    pathname: "/admin",
    params: [
      "section",
      "q",
      "status",
      "archived",
      "missingPhoto",
      "combined",
      "backlog",
      "attention",
      "page",
    ],
  },
  supporters: {
    pathname: "/admin/supporters",
    params: ["role", "page"],
  },
  content: {
    pathname: "/admin/content",
    params: [
      "type",
      "status",
      "publishedFrom",
      "publishedTo",
      "map",
      "hasUpdate",
      "draftState",
      "quality",
      "qualityPage",
      "backlog",
      "review_kind",
      "review_quality",
      "page",
    ],
  },
};

const BOOLEAN_PARAMS = new Set(["archived", "missingPhoto", "combined"]);
const PAGE_PARAMS = new Set(["page", "qualityPage"]);

function defaultStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function isActorId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 200;
}

function storageKey(actorId: string, key: RecordListKey) {
  return `${STORAGE_PREFIX}${encodeURIComponent(actorId)}.${key}`;
}

function memoryKey(actorId: string, key: RecordListKey) {
  return `${actorId}:${key}`;
}

function normalizePathname(pathname: string) {
  return pathname.replace(/\/+$/, "") || "/";
}

/**
 * Converts a list URL to the small, canonical shape shared by the list and record editor.
 * The origin pathname must belong to the expected list, only known filter keys survive, and
 * pages are bounded integers, so a remembered link cannot become an open redirect or carry
 * unrelated navigation state back into the editor.
 */
export function recordListHref(key: RecordListKey, rawHref: string): string | null {
  if (!rawHref) return null;
  let url: URL;
  try {
    url = new URL(rawHref, LIST_ORIGIN);
  } catch {
    return null;
  }
  const origin = LIST_ORIGINS[key];
  if (!origin || url.origin !== LIST_ORIGIN) return null;
  if (normalizePathname(url.pathname) !== origin.pathname) return null;

  const output = new URLSearchParams();
  for (const name of origin.params) {
    const values = url.searchParams.getAll(name);
    if (values.length !== 1) continue;
    const value = values[0] ?? "";
    if (!value || value.length > 240) continue;
    if (PAGE_PARAMS.has(name)) {
      const page = Number(value);
      if (Number.isSafeInteger(page) && page > 1 && page <= 100000) {
        output.set(name, String(page));
      }
      continue;
    }
    if (BOOLEAN_PARAMS.has(name)) {
      if (value === "true") output.set(name, "true");
      continue;
    }
    output.set(name, value);
  }
  const query = output.toString();
  return origin.pathname + (query ? `?${query}` : "");
}

function parseSnapshot(raw: string | null, expectedHref: string): RecordListSnapshot | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const snapshot = value as Record<string, unknown>;
    if (
      typeof snapshot.href !== "string" ||
      snapshot.href !== expectedHref ||
      typeof snapshot.activeId !== "string" ||
      !snapshot.activeId ||
      !Array.isArray(snapshot.ids)
    ) {
      return null;
    }
    const ids = [
      ...new Set(
        snapshot.ids
          .filter((id): id is string => typeof id === "string" && id.length > 0)
          .slice(0, 200),
      ),
    ];
    if (ids.length === 0 || !ids.includes(snapshot.activeId)) return null;
    return { href: snapshot.href, ids, activeId: snapshot.activeId };
  } catch {
    return null;
  }
}

function loadSnapshot(
  key: RecordListKey,
  actorId: string,
  expectedHref: string,
  storage: StorageLike | null,
): RecordListSnapshot | null {
  let stored: RecordListSnapshot | null = null;
  try {
    stored = parseSnapshot(storage?.getItem(storageKey(actorId, key)) ?? null, expectedHref);
  } catch {
    stored = null;
  }
  const cached = memory.get(memoryKey(actorId, key)) ?? null;
  if (cached && cached.href === expectedHref && cached.ids.includes(cached.activeId)) {
    return cached;
  }
  return stored;
}

function loadAnySnapshot(
  key: RecordListKey,
  actorId: string,
  storage: StorageLike | null,
): RecordListSnapshot | null {
  const cached = memory.get(memoryKey(actorId, key));
  if (cached) {
    const canonical = recordListHref(key, cached.href);
    if (canonical && canonical === cached.href && cached.ids.includes(cached.activeId)) {
      return cached;
    }
  }
  try {
    const raw = storage?.getItem(storageKey(actorId, key)) ?? null;
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    const href =
      value &&
      typeof value === "object" &&
      typeof (value as Record<string, unknown>).href === "string"
        ? recordListHref(key, (value as Record<string, unknown>).href as string)
        : null;
    return href ? parseSnapshot(raw, href) : null;
  } catch {
    return null;
  }
}

function persistSnapshot(
  key: RecordListKey,
  actorId: string,
  snapshot: RecordListSnapshot,
  storage: StorageLike | null,
) {
  memory.set(memoryKey(actorId, key), snapshot);
  try {
    storage?.setItem(storageKey(actorId, key), JSON.stringify(snapshot));
  } catch {
    // The current tab can still use the in-memory copy when storage is blocked.
  }
}

/** Remember the list that actually owned the record link the operator just selected. */
export function rememberRecordListSelection(
  key: RecordListKey,
  actorId: string | null | undefined,
  rawHref: string,
  ids: readonly string[],
  selectedId: string,
  storage: StorageLike | null = defaultStorage(),
): boolean {
  if (!isActorId(actorId) || !selectedId) return false;
  const href = recordListHref(key, rawHref);
  const safeIds = [...new Set(ids.filter((id) => typeof id === "string" && id.length > 0))].slice(
    0,
    200,
  );
  if (!href || safeIds.length === 0 || !safeIds.includes(selectedId)) {
    clearRecordList(key, actorId, storage);
    return false;
  }
  persistSnapshot(key, actorId, { href, ids: safeIds, activeId: selectedId }, storage);
  return true;
}

/**
 * Resolve the next/back context for the current record. The actor, exact list URL, selected
 * record and current record must all agree; otherwise the caller gets no continuation link.
 */
export function readRecordListReturn(
  key: RecordListKey,
  actorId: string | null | undefined,
  currentId: string,
  expectedRawHref: string | null | undefined,
  storage: StorageLike | null = defaultStorage(),
): RecordListReturn | null {
  if (!isActorId(actorId) || !currentId || !expectedRawHref) return null;
  const expectedHref = recordListHref(key, expectedRawHref);
  if (!expectedHref) return null;
  const snapshot = loadSnapshot(key, actorId, expectedHref, storage);
  if (!snapshot || snapshot.activeId !== currentId) return null;
  const index = snapshot.ids.indexOf(currentId);
  if (index < 0) return null;
  return {
    href: snapshot.href,
    nextId: snapshot.ids[index + 1] ?? null,
  };
}

/** Move the one-shot selection forward before navigating to the next record in the same list. */
export function advanceRecordListSelection(
  key: RecordListKey,
  actorId: string | null | undefined,
  fromId: string,
  nextId: string,
  storage: StorageLike | null = defaultStorage(),
): boolean {
  if (!isActorId(actorId) || !fromId || !nextId) return false;
  const cached = loadAnySnapshot(key, actorId, storage);
  if (!cached || cached.activeId !== fromId || !cached.ids.includes(nextId)) return false;
  persistSnapshot(key, actorId, { ...cached, activeId: nextId }, storage);
  return true;
}

export function clearRecordList(
  key: RecordListKey,
  actorId: string | null | undefined,
  storage: StorageLike | null = defaultStorage(),
) {
  if (!isActorId(actorId)) return;
  memory.delete(memoryKey(actorId, key));
  try {
    storage?.removeItem(storageKey(actorId, key));
  } catch {
    // Ignore unavailable browser storage.
  }
}

/** Drop every remembered selection (sign-out, account switch or direct QuickNav record visit). */
export function clearRecordListSelections(storage: StorageLike | null = defaultStorage()) {
  memory.clear();
  if (!storage) return;
  try {
    const count = typeof storage.length === "number" ? storage.length : 0;
    if (typeof storage.key !== "function") return;
    const keys: string[] = [];
    for (let index = 0; index < count; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(STORAGE_PREFIX)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch {
    // Ignore unavailable browser storage.
  }
}

export function recordLinkFromList(listHref: string, pathname: string) {
  if (!pathname.startsWith("/admin/")) return pathname;
  try {
    const url = new URL(listHref, LIST_ORIGIN);
    if (url.origin !== LIST_ORIGIN) return pathname;
    return pathname + url.search;
  } catch {
    return pathname;
  }
}

export function verifiedRecordListActor(
  identity:
    | {
        admin?: {
          authUserId?: string | null;
          status?: string | null;
        } | null;
      }
    | undefined,
  liveActor?: string | null,
): string | null {
  const admin = identity?.admin;
  if (!admin || admin.status !== "active" || !isActorId(admin.authUserId)) return null;
  if (liveActor !== undefined && liveActor !== admin.authUserId) return null;
  return admin.authUserId;
}

/** Verified active admin actor for the current tab; null until the identity is confirmed. */
export function useRecordListActor(): string | null {
  const query = useQuery(adminIdentityQueryOptions());
  const actorId = verifiedRecordListActor(query.data);
  const previous = useRef<string | null>(null);

  useEffect(() => {
    if (previous.current && previous.current !== actorId) clearRecordListSelections();
    previous.current = actorId;
  }, [actorId]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const clear = () => clearRecordListSelections();
    window.addEventListener("hkscda-admin-identity-cleared", clear);
    return () => window.removeEventListener("hkscda-admin-identity-cleared", clear);
  }, []);

  return actorId;
}
