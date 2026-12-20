import type { AdminRole } from "./access";

export const ONBOARDING_NEW_ACCOUNT_WINDOW_DAYS = 30;

export const ONBOARDING_STEP_IDS = [
  "quick_nav",
  "setup_health",
  "payment_methods",
  "access_roles",
  "adoption_queue",
  "followup_tasks",
  "volunteer_overview",
  "content_review",
  "payment_exceptions",
  "sponsorship_proofs",
  "supporter_records",
] as const;

export type OnboardingStepId = (typeof ONBOARDING_STEP_IDS)[number];

export const ONBOARDING_STEPS_BY_ROLE: Record<AdminRole, readonly OnboardingStepId[]> = {
  admin: [
    "quick_nav",
    "setup_health",
    "payment_methods",
    "access_roles",
    "adoption_queue",
    "payment_exceptions",
    "content_review",
  ],
  staff: ["quick_nav", "adoption_queue", "followup_tasks", "volunteer_overview", "content_review"],
  treasurer: [
    "quick_nav",
    "setup_health",
    "payment_methods",
    "payment_exceptions",
    "sponsorship_proofs",
    "supporter_records",
  ],
};

/**
 * The onboarding drawer links use the same focus-queue URLs as Today and QuickNav. The QuickNav
 * step has no destination: it is completed when the QuickNav dialog is opened.
 */
export const ONBOARDING_STEP_HREF: Record<OnboardingStepId, string | null> = {
  quick_nav: null,
  setup_health: "/admin/setup",
  payment_methods: "/admin/payment-methods",
  access_roles: "/admin/access",
  adoption_queue: "/admin/applications?owner=unassigned&backlog=case",
  followup_tasks: "/admin/coordinator/tasks?due=overdue&backlog=case",
  volunteer_overview: "/admin/volunteers",
  content_review: "/admin/content?quality=expired&backlog=content",
  payment_exceptions: "/admin/payments?backlog=payment",
  sponsorship_proofs: "/admin/sponsorships?proof=pending&backlog=proof",
  supporter_records: "/admin/supporters",
};

export type OnboardingResponse = {
  role: AdminRole;
  isNewAccount: boolean;
  /** True once this role has saved any onboarding state, including after a manual reopen. */
  started: boolean;
  completedStepIds: OnboardingStepId[];
  dismissed: boolean;
  allCompleted: boolean;
};

export type OnboardingCommand =
  | { action: "complete_step"; stepId: OnboardingStepId }
  | { action: "dismiss" }
  | { action: "reopen" };

export function isOnboardingStepId(value: string): value is OnboardingStepId {
  return (ONBOARDING_STEP_IDS as readonly string[]).includes(value);
}

export function isOnboardingStepForRole(role: AdminRole, stepId: OnboardingStepId) {
  return ONBOARDING_STEPS_BY_ROLE[role].includes(stepId);
}

export function onboardingStepForPath(role: AdminRole, pathname: string): OnboardingStepId | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  for (const stepId of ONBOARDING_STEPS_BY_ROLE[role]) {
    const href = ONBOARDING_STEP_HREF[stepId];
    if (!href) continue;
    const target = href.split("?")[0]!.replace(/\/+$/, "") || "/";
    if (path === target || path.startsWith(`${target}/`)) return stepId;
  }
  return null;
}

/**
 * New accounts and accounts newly re-invited inside the window see Start Here by default. Older
 * accounts stay on their existing Today view until they explicitly open the guide from Setup or
 * Page Help; that writes a state row with `started: true`.
 */
export function shouldShowOnboarding(response: OnboardingResponse): boolean {
  if (response.dismissed) return false;
  return response.isNewAccount || response.started;
}
