import {
  canRoleAccessAdminArea,
  type AdminAccessArea,
  type AdminRole,
} from "../../../lib/admin/access";
import type { AdminNavItemId } from "../adminNav";
import type { VolunteerWorkspacePageId } from "../volunteerWorkspaceCopy";

export const SETTINGS_GROUP_ORDER = [
  "access",
  "payments",
  "adoptions",
  "volunteers",
  "content",
] as const;

export type SettingsGroupId = (typeof SETTINGS_GROUP_ORDER)[number];
export type SettingsDestinationId =
  | "access-management"
  | "payment-methods"
  | "coordinator-statuses"
  | "volunteer-settings"
  | "volunteer-daily-settings"
  | "volunteer-assessments"
  | "volunteer-sources"
  | "volunteer-simulation"
  | "faq"
  | "about-pages"
  | "adoption-information"
  | "knowledge"
  | "governance"
  | "partner-logos";

export type SettingsLabel =
  | { source: "nav"; id: AdminNavItemId }
  | { source: "volunteer"; id: VolunteerWorkspacePageId };

export type SettingsDestination = {
  id: SettingsDestinationId;
  to: string;
  area: AdminAccessArea;
  group: SettingsGroupId;
  label: SettingsLabel;
};

export const SETTINGS_DESTINATIONS: readonly SettingsDestination[] = [
  {
    id: "access-management",
    to: "/admin/access",
    area: "accessManagement",
    group: "access",
    label: { source: "nav", id: "access-management" },
  },
  {
    id: "payment-methods",
    to: "/admin/payment-methods",
    area: "payments",
    group: "payments",
    label: { source: "nav", id: "payment-methods" },
  },
  {
    id: "coordinator-statuses",
    to: "/admin/coordinator/statuses",
    area: "coordinatorStatuses",
    group: "adoptions",
    label: { source: "nav", id: "coordinator-statuses" },
  },
  {
    id: "volunteer-settings",
    to: "/admin/volunteers/settings",
    area: "volunteerPolicyManagement",
    group: "volunteers",
    label: { source: "nav", id: "volunteer-settings" },
  },
  {
    id: "volunteer-daily-settings",
    to: "/admin/volunteers/daily-settings",
    area: "volunteerPolicyManagement",
    group: "volunteers",
    label: { source: "volunteer", id: "daily-settings" },
  },
  {
    id: "volunteer-assessments",
    to: "/admin/volunteers/assessments",
    area: "volunteerPolicyManagement",
    group: "volunteers",
    label: { source: "volunteer", id: "assessments" },
  },
  {
    id: "volunteer-sources",
    to: "/admin/volunteers/sources",
    area: "volunteerPolicyManagement",
    group: "volunteers",
    label: { source: "volunteer", id: "sources" },
  },
  {
    id: "volunteer-simulation",
    to: "/admin/volunteers/simulation",
    area: "volunteerPolicyManagement",
    group: "volunteers",
    label: { source: "volunteer", id: "simulation" },
  },
  {
    id: "faq",
    to: "/admin/faq",
    area: "faqManagement",
    group: "content",
    label: { source: "nav", id: "faq" },
  },
  {
    id: "about-pages",
    to: "/admin/content/about",
    area: "contentManagement",
    group: "content",
    label: { source: "nav", id: "about-pages" },
  },
  {
    id: "adoption-information",
    to: "/admin/content/adoption",
    area: "contentManagement",
    group: "content",
    label: { source: "nav", id: "adoption-information" },
  },
  {
    id: "knowledge",
    to: "/admin/content/knowledge",
    area: "contentManagement",
    group: "content",
    label: { source: "nav", id: "knowledge" },
  },
  {
    id: "governance",
    to: "/admin/governance",
    area: "governanceManagement",
    group: "content",
    label: { source: "nav", id: "governance" },
  },
  {
    id: "partner-logos",
    to: "/admin/site/partner-logos",
    area: "contentManagement",
    group: "content",
    label: { source: "nav", id: "partner-logos" },
  },
];

export function settingsDestinationsForRole(role: AdminRole): SettingsDestination[] {
  return SETTINGS_DESTINATIONS.filter((destination) =>
    canRoleAccessAdminArea(role, destination.area),
  );
}
