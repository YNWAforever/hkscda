import { donationMethods, type DonationMethod } from "../donations/contracts";
import type { AdminRole } from "./access";

export const SETUP_HISTORY_SOURCES = [
  "payment_methods",
  "adoption_statuses",
  "access",
  "volunteer_policy",
] as const;

export type SetupHistorySource = (typeof SETUP_HISTORY_SOURCES)[number];
export type SetupHistoryFilter = "all" | SetupHistorySource;

export const SETUP_HISTORY_SOURCE_HREF: Record<SetupHistorySource, string> = {
  payment_methods: "/admin/payment-methods",
  adoption_statuses: "/admin/coordinator/statuses",
  access: "/admin/access",
  volunteer_policy: "/admin/volunteers/settings",
};

export const SETUP_HISTORY_SOURCE_LIMIT = 8;
export const SETUP_HISTORY_TOTAL_LIMIT = 8;

export const PAYMENT_METHOD_HISTORY_ACTIONS = {
  "payment_public_config.create": "payment_method.created",
  "payment_public_config.update": "payment_method.updated",
  "payment_public_config.submit": "payment_method.submitted",
  "payment_public_config.withdraw": "payment_method.withdrawn",
  "payment_public_config.return_to_draft": "payment_method.returned_to_draft",
  "payment_public_config.delete": "payment_method.deleted",
  "payment_public_config.publish": "payment_method.published",
  "payment_public_config.archive": "payment_method.archived",
} as const;

export const ADOPTION_STATUS_HISTORY_ACTIONS = {
  "coordinator_status.create": "adoption_status.created",
  "coordinator_status.update": "adoption_status.updated",
  "coordinator_status.delete": "adoption_status.deleted",
} as const;

export const ACCESS_HISTORY_ACTIONS = {
  "admin_user.invite": "access.invited",
  "admin_user.invite_resend": "access.invite_resent",
  "admin_user.role_update": "access.role_changed",
  "admin_user.disable": "access.disabled",
  "admin_user.reactivate": "access.reactivated",
  "admin_user.activate_from_invite": "access.invite_accepted",
  "admin_user.update": "access.updated",
} as const;

export const SETUP_HISTORY_ACTION_CODES = [
  "payment_method.created",
  "payment_method.updated",
  "payment_method.submitted",
  "payment_method.withdrawn",
  "payment_method.returned_to_draft",
  "payment_method.deleted",
  "payment_method.published",
  "payment_method.archived",
  "adoption_status.created",
  "adoption_status.updated",
  "adoption_status.deleted",
  "access.invited",
  "access.invite_resent",
  "access.role_changed",
  "access.disabled",
  "access.reactivated",
  "access.invite_accepted",
  "access.updated",
  "volunteer_policy.version_saved",
] as const;

export type SetupHistoryActionCode = (typeof SETUP_HISTORY_ACTION_CODES)[number];

export type SetupHistoryTarget =
  | { kind: "payment_method"; method: DonationMethod | null; reference: string }
  | {
      kind: "adoption_status";
      labelZh: string | null;
      labelEn: string | null;
      reference: string;
    }
  | { kind: "access_account"; role: AdminRole | null; reference: string }
  | { kind: "volunteer_policy"; reference: string };

export type SetupHistoryItem = {
  id: string;
  source: SetupHistorySource;
  action: SetupHistoryActionCode;
  actorEmail: string | null;
  target: SetupHistoryTarget;
  timestamp: string;
};

export type SetupHistoryResponse = {
  items: SetupHistoryItem[];
  checkedAt: string;
  complete: boolean;
  unavailableSources: SetupHistorySource[];
};

export function filteredSetupHistoryItems(
  items: readonly SetupHistoryItem[],
  filter: SetupHistoryFilter,
): SetupHistoryItem[] {
  return filter === "all" ? [...items] : items.filter((item) => item.source === filter);
}

export function setupHistoryReference(value: unknown): string {
  if (typeof value !== "string") return "";
  const compact = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return compact.length >= 6 ? compact.slice(-6) : "";
}

function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

function replaceControlCharacters(value: string): string {
  let result = "";
  for (const character of value) {
    const code = character.charCodeAt(0);
    result += code < 32 || code === 127 ? " " : character;
  }
  return result;
}

export function sanitizeHistoryEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (
    trimmed.length < 3 ||
    trimmed.length > 254 ||
    hasControlCharacter(trimmed) ||
    !/^[^\s@]+@[^\s@]+$/.test(trimmed)
  ) {
    return null;
  }
  return trimmed;
}

export function sanitizeHistoryLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = replaceControlCharacters(value).replace(/\s+/g, " ").trim().slice(0, 80);
  return cleaned.length > 0 ? cleaned : null;
}

export function isSetupHistorySource(value: string): value is SetupHistorySource {
  return (SETUP_HISTORY_SOURCES as readonly string[]).includes(value);
}

export function isDonationMethod(value: unknown): value is DonationMethod {
  return typeof value === "string" && (donationMethods as readonly string[]).includes(value);
}

export function isAdminRoleValue(value: unknown): value is AdminRole {
  return value === "staff" || value === "treasurer" || value === "admin";
}
