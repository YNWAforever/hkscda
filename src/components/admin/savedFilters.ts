import { isSavedViewScreen, sanitizeSavedViewPreset } from "./savedViewCatalog";

export type SavedFilterStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const PREFIX = "hkscda.admin.saved-filters";
const MAX_PRESET_LENGTH = 4000;

function storageKey(screen: string, actorId: string) {
  return `${PREFIX}.${screen}.${actorId}`;
}

function defaultStorage(): SavedFilterStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function readSavedFilter(
  screen: string,
  actorId: string,
  storage: SavedFilterStorage | null = defaultStorage(),
): string | null {
  if (!actorId || !storage || !isSavedViewScreen(screen)) return null;
  try {
    const value = storage.getItem(storageKey(screen, actorId));
    if (!value || value.length > MAX_PRESET_LENGTH) return null;
    const safe = sanitizeSavedViewPreset(screen, value);
    return safe || null;
  } catch {
    return null;
  }
}

export function writeSavedFilter(
  screen: string,
  actorId: string,
  preset: string,
  storage: SavedFilterStorage | null = defaultStorage(),
): boolean {
  if (!actorId || !storage || !isSavedViewScreen(screen)) return false;
  if (!preset || preset.length > MAX_PRESET_LENGTH) return false;
  const safe = sanitizeSavedViewPreset(screen, preset);
  if (!safe) return false;
  try {
    storage.setItem(storageKey(screen, actorId), safe);
    return true;
  } catch {
    return false;
  }
}

export function clearSavedFilter(
  screen: string,
  actorId: string,
  storage: SavedFilterStorage | null = defaultStorage(),
): boolean {
  if (!actorId || !storage) return false;
  try {
    storage.removeItem(storageKey(screen, actorId));
    return true;
  } catch {
    return false;
  }
}
