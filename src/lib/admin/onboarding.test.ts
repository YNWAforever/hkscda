import { describe, expect, test } from "bun:test";

import type { AdminRole } from "./access";
import {
  isOnboardingStepForRole,
  ONBOARDING_STEPS_BY_ROLE,
  ONBOARDING_STEP_HREF,
  onboardingStepForPath,
  shouldShowOnboarding,
  type OnboardingResponse,
} from "./onboarding";

const ROLES: AdminRole[] = ["staff", "treasurer", "admin"];

describe("admin onboarding catalog", () => {
  test("every role has QuickNav and only its permitted pages", () => {
    for (const role of ROLES) {
      expect(ONBOARDING_STEPS_BY_ROLE[role]).toContain("quick_nav");
      expect(new Set(ONBOARDING_STEPS_BY_ROLE[role]).size).toBe(
        ONBOARDING_STEPS_BY_ROLE[role].length,
      );
    }
    expect(ONBOARDING_STEPS_BY_ROLE.admin).toContain("access_roles");
    expect(ONBOARDING_STEPS_BY_ROLE.admin).toContain("payment_methods");
    expect(ONBOARDING_STEPS_BY_ROLE.admin).not.toContain("supporter_records");
    expect(ONBOARDING_STEPS_BY_ROLE.staff).not.toContain("access_roles");
    expect(ONBOARDING_STEPS_BY_ROLE.staff).not.toContain("payment_methods");
    expect(ONBOARDING_STEPS_BY_ROLE.staff).not.toContain("supporter_records");
    expect(ONBOARDING_STEPS_BY_ROLE.treasurer).toContain("payment_methods");
    expect(ONBOARDING_STEPS_BY_ROLE.treasurer).not.toContain("access_roles");
    expect(ONBOARDING_STEPS_BY_ROLE.treasurer).not.toContain("adoption_queue");
  });

  test("step links use focus queues and QuickNav has no destination", () => {
    expect(ONBOARDING_STEP_HREF.quick_nav).toBeNull();
    expect(ONBOARDING_STEP_HREF.adoption_queue).toBe(
      "/admin/applications?owner=unassigned&backlog=case",
    );
    expect(ONBOARDING_STEP_HREF.followup_tasks).toBe(
      "/admin/coordinator/tasks?due=overdue&backlog=case",
    );
    expect(ONBOARDING_STEP_HREF.payment_exceptions).toBe("/admin/payments?backlog=payment");
    expect(ONBOARDING_STEP_HREF.sponsorship_proofs).toBe(
      "/admin/sponsorships?proof=pending&backlog=proof",
    );
    expect(ONBOARDING_STEP_HREF.content_review).toBe(
      "/admin/content?quality=expired&backlog=content",
    );
  });

  test("matches destination arrival to the right role step without matching QuickNav", () => {
    expect(onboardingStepForPath("admin", "/admin/payment-methods")).toBe("payment_methods");
    expect(onboardingStepForPath("admin", "/admin/payment-methods/abc")).toBe("payment_methods");
    expect(onboardingStepForPath("admin", "/admin/payments")).toBe("payment_exceptions");
    expect(onboardingStepForPath("admin", "/admin/applications/case-1")).toBe("adoption_queue");
    expect(onboardingStepForPath("admin", "/admin/tasks")).toBeNull();
    expect(onboardingStepForPath("staff", "/admin/payment-methods")).toBeNull();
    expect(onboardingStepForPath("staff", "/admin/coordinator/tasks/")).toBe("followup_tasks");
    expect(onboardingStepForPath("treasurer", "/admin/supporters")).toBe("supporter_records");
  });

  test("only allows steps assigned to the actor role", () => {
    expect(isOnboardingStepForRole("admin", "access_roles")).toBe(true);
    expect(isOnboardingStepForRole("staff", "access_roles")).toBe(false);
    expect(isOnboardingStepForRole("treasurer", "payment_methods")).toBe(true);
    expect(isOnboardingStepForRole("staff", "payment_methods")).toBe(false);
  });

  test("shows for new or explicitly started guides, and hides dismissed ones", () => {
    const base: OnboardingResponse = {
      role: "staff",
      isNewAccount: false,
      started: false,
      completedStepIds: [],
      dismissed: false,
      allCompleted: false,
    };
    expect(shouldShowOnboarding(base)).toBe(false);
    expect(shouldShowOnboarding({ ...base, isNewAccount: true })).toBe(true);
    expect(shouldShowOnboarding({ ...base, started: true })).toBe(true);
    expect(shouldShowOnboarding({ ...base, isNewAccount: true, dismissed: true })).toBe(false);
    expect(shouldShowOnboarding({ ...base, started: true, dismissed: true })).toBe(false);
  });
});
