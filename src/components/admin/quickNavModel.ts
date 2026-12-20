import type { SavedViewScreen } from "./savedViewCatalog";

export type QuickNavSection = "do_next" | "review" | "settings" | "saved" | "record";

export const QUICK_NAV_SECTION_ORDER: readonly QuickNavSection[] = [
  "do_next",
  "review",
  "settings",
  "saved",
  "record",
];

export type QuickNavEntry = {
  id: string;
  label: string;
  meta: string;
  to: string;
  pendingCount?: number;
  section: QuickNavSection;
  keywords?: readonly string[];
  showWhenEmpty?: boolean;
  recent?: boolean;
  pinScreen?: SavedViewScreen;
};

export function matchesQuickNavQuery(entry: QuickNavEntry, rawQuery: string): boolean {
  const terms = rawQuery.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const text = [entry.label, entry.meta, ...(entry.keywords ?? [])].join(" ").toLocaleLowerCase();
  return terms.every((term) => text.includes(term));
}

export function groupQuickNavEntries(entries: readonly QuickNavEntry[]) {
  return QUICK_NAV_SECTION_ORDER.map((section) => ({
    section,
    entries: entries.filter((entry) => entry.section === section),
  })).filter((group) => group.entries.length > 0);
}
