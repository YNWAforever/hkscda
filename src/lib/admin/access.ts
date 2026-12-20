export type AdminRole = "staff" | "treasurer" | "admin";
export type AdminStatus = "pending" | "active" | "disabled";

export type AdminDashboardSection =
  | "cat"
  | "dog"
  | "sponsor"
  | "applications"
  | "payments"
  | "supporters"
  | "volunteers"
  | "content"
  | "access";

export type AdminAccessArea =
  | "taskOverview"
  | "setupHealth"
  | "animals"
  | "adoptionCases"
  | "manualIntake"
  | "coordinatorTasks"
  | "adopters"
  | "coordinatorReports"
  | "coordinatorStatuses"
  | "payments"
  | "supporters"
  | "internshipManagement"
  | "volunteerManagement"
  | "volunteerPolicyManagement"
  | "contentManagement"
  | "governanceManagement"
  | "sponsorshipRead"
  | "sponsorshipFinance"
  | "sponsorshipReview"
  | "faqManagement"
  | "accessManagement";

export type AdminIdentity = {
  id: string;
  authUserId: string;
  email: string;
  role: AdminRole;
  status: AdminStatus;
};

const ROLE_ACCESS: Record<AdminRole, ReadonlySet<AdminAccessArea>> = {
  staff: new Set([
    "taskOverview",
    "setupHealth",
    "animals",
    "adoptionCases",
    "manualIntake",
    "coordinatorTasks",
    "adopters",
    "coordinatorReports",
    "volunteerManagement",
    "internshipManagement",
    "payments",
    "contentManagement",
    "sponsorshipRead",
    "sponsorshipReview",
    "faqManagement",
  ]),
  treasurer: new Set([
    "taskOverview",
    "setupHealth",
    "payments",
    "supporters",
    "sponsorshipRead",
    "sponsorshipFinance",
  ]),
  admin: new Set([
    "taskOverview",
    "setupHealth",
    "animals",
    "adoptionCases",
    "manualIntake",
    "coordinatorTasks",
    "adopters",
    "coordinatorReports",
    "coordinatorStatuses",
    "volunteerPolicyManagement",
    "volunteerManagement",
    "internshipManagement",
    "payments",
    "supporters",
    "contentManagement",
    "governanceManagement",
    "sponsorshipRead",
    "sponsorshipFinance",
    "sponsorshipReview",
    "faqManagement",
    "accessManagement",
  ]),
};

const NAV_ITEM_AREAS: Record<string, AdminAccessArea> = {
  setup: "setupHealth",
  cat: "animals",
  dog: "animals",
  sponsor: "animals",
  "sponsorship-pledges": "sponsorshipRead",
  applications: "adoptionCases",
  "coordinator-inbox": "manualIntake",
  "coordinator-intake": "manualIntake",
  "coordinator-tasks": "coordinatorTasks",
  "coordinator-adopters": "adopters",
  "coordinator-reports": "coordinatorReports",
  "coordinator-statuses": "coordinatorStatuses",
  internships: "internshipManagement",
  volunteers: "volunteerManagement",
  "volunteer-settings": "volunteerPolicyManagement",
  "volunteer-group-enquiries": "volunteerManagement",
  payments: "payments",
  "payment-methods": "payments",
  content: "contentManagement",
  "partner-logos": "contentManagement",
  "adoption-information": "contentManagement",
  knowledge: "contentManagement",
  governance: "governanceManagement",
  faq: "faqManagement",
  "about-pages": "contentManagement",
  supporters: "supporters",
  "access-management": "accessManagement",
};

const FIRST_ALLOWED_ROUTE: Record<AdminRole, string> = {
  staff: "/admin?section=cat",
  treasurer: "/admin/payments",
  admin: "/admin?section=cat",
};

export function canRoleAccessAdminArea(role: AdminRole, area: AdminAccessArea) {
  return ROLE_ACCESS[role].has(area);
}

export function getFirstAllowedAdminRoute(role: AdminRole) {
  return FIRST_ALLOWED_ROUTE[role];
}

/**
 * Whether the user was invited but never accepted the invite. Such a user, once disabled,
 * must be re-invited rather than reactivated, or they become active without accepting
 * (BUG-55). An admin created before invites were tracked has no invite date and is not one.
 */
export function hasUnacceptedInvite(user: {
  invitedAt: string | null;
  inviteAcceptedAt: string | null;
}) {
  return user.invitedAt !== null && user.inviteAcceptedAt === null;
}

export function getAdminAreaForLocation(input: {
  pathname: string;
  section?: AdminDashboardSection;
}): AdminAccessArea {
  if (input.pathname === "/admin/tasks") return "taskOverview";
  if (input.pathname === "/admin/operations") return "taskOverview";
  if (input.pathname === "/admin/setup") return "setupHealth";
  if (input.pathname === "/admin") {
    return input.section === "payments" ? "payments" : "animals";
  }
  if (input.pathname.startsWith("/admin/payments")) return "payments";
  if (input.pathname.startsWith("/admin/sponsorships")) return "sponsorshipRead";
  if (input.pathname.startsWith("/admin/payment-methods")) return "payments";
  if (input.pathname.startsWith("/admin/animals")) return "animals";
  if (input.pathname.startsWith("/admin/applications")) return "adoptionCases";
  if (input.pathname.startsWith("/admin/coordinator/inbox")) return "manualIntake";
  if (input.pathname.startsWith("/admin/coordinator/intake")) return "manualIntake";
  if (input.pathname.startsWith("/admin/coordinator/tasks")) return "coordinatorTasks";
  if (input.pathname.startsWith("/admin/coordinator/adopters")) return "adopters";
  if (input.pathname.startsWith("/admin/coordinator/reports")) return "coordinatorReports";
  if (input.pathname.startsWith("/admin/coordinator/statuses")) return "coordinatorStatuses";
  if (
    input.pathname === "/admin/volunteers/settings" ||
    input.pathname.startsWith("/admin/volunteers/settings/") ||
    input.pathname === "/admin/volunteers/sources" ||
    input.pathname.startsWith("/admin/volunteers/sources/") ||
    input.pathname === "/admin/volunteers/simulation" ||
    input.pathname.startsWith("/admin/volunteers/simulation/") ||
    input.pathname === "/admin/volunteers/daily-settings" ||
    input.pathname.startsWith("/admin/volunteers/daily-settings/") ||
    input.pathname === "/admin/volunteers/assessments" ||
    input.pathname.startsWith("/admin/volunteers/assessments/")
  )
    return "volunteerPolicyManagement";
  if (input.pathname.startsWith("/admin/internships")) return "internshipManagement";
  if (input.pathname.startsWith("/admin/volunteers")) return "volunteerManagement";
  if (input.pathname.startsWith("/admin/supporters")) return "supporters";
  if (input.pathname.startsWith("/admin/content")) return "contentManagement";
  if (input.pathname.startsWith("/admin/site")) return "contentManagement";
  if (input.pathname.startsWith("/admin/governance")) return "governanceManagement";
  if (input.pathname.startsWith("/admin/faq")) return "faqManagement";
  if (input.pathname.startsWith("/admin/access")) return "accessManagement";
  return "animals";
}

export function filterAdminNavItemIdsByRole(itemIds: string[], role: AdminRole) {
  return itemIds.filter((itemId) => {
    const area = NAV_ITEM_AREAS[itemId];
    return area ? canRoleAccessAdminArea(role, area) : false;
  });
}

export function canRoleAccessAdminNavItem(itemId: string, role: AdminRole) {
  const area = NAV_ITEM_AREAS[itemId];
  return area ? canRoleAccessAdminArea(role, area) : false;
}
