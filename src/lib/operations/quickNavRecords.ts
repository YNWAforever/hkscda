import type { AdminRole } from "../admin/access";

export const QUICK_NAV_RECORD_KINDS = [
  "adoption_case",
  "animal",
  "content",
  "supporter",
  "volunteer",
] as const;

export type QuickNavRecordKind = (typeof QUICK_NAV_RECORD_KINDS)[number];

export type QuickNavRecordHit = {
  id: string;
  kind: QuickNavRecordKind;
  label: string;
  meta: string | null;
  href: string;
};

export const QUICK_NAV_SEARCH_MIN_LENGTH = 2;
export const QUICK_NAV_SEARCH_MAX_LENGTH = 80;
export const QUICK_NAV_RECORD_LIMIT = 16;

const ROLE_RECORD_KINDS: Record<AdminRole, readonly QuickNavRecordKind[]> = {
  admin: ["adoption_case", "animal", "content", "supporter", "volunteer"],
  staff: ["adoption_case", "animal", "content", "volunteer"],
  treasurer: ["supporter"],
};

export function allowedQuickNavRecordKinds(role: AdminRole): QuickNavRecordKind[] {
  return [...ROLE_RECORD_KINDS[role]];
}
