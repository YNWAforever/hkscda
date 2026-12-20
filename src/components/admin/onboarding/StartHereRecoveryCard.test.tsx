import { describe, expect, mock, test } from "bun:test";

import type { OnboardingResponse } from "../../../lib/admin/onboarding";
import { renderAdminInChinese, renderAdminInEnglish, expectNoChineseText } from "../i18n/testing";

const realQuery = await import("@tanstack/react-query");
const realRouter = await import("@tanstack/react-router");
let onboarding: Record<string, unknown> = {};

mock.module("@tanstack/react-query", () => ({
  ...realQuery,
  useQueryClient: () => ({ setQueryData: () => {} }),
  useMutation: () => ({
    mutate: () => {},
    mutateAsync: async () => ({}),
    isPending: false,
    isError: false,
  }),
  useQuery: () => onboarding,
}));

mock.module("@tanstack/react-router", () => ({
  ...realRouter,
  useNavigate: () => async () => {},
}));

const { AdminQuickNavContext } = await import("../adminQuickNavContext");
const { StartHereRecoveryCard } = await import("./StartHereRecoveryCard");

const admin = { authUserId: "auth-admin", role: "admin" as const, status: "active" as const };

function response(overrides: Partial<OnboardingResponse> = {}): OnboardingResponse {
  return {
    role: "admin",
    isNewAccount: false,
    started: false,
    completedStepIds: [],
    dismissed: false,
    allCompleted: false,
    ...overrides,
  };
}

function renderCard(role: "staff" | "treasurer" | "admin" = "admin") {
  return (
    <AdminQuickNavContext.Provider value={{ open: () => {} }}>
      <StartHereRecoveryCard admin={{ ...admin, role }} />
    </AdminQuickNavContext.Provider>
  );
}

describe("Start Here recovery card", () => {
  test("shows the first next-step action for a not-started old account", () => {
    onboarding = { data: response() };
    const english = renderAdminInEnglish(renderCard());
    expectNoChineseText(english);
    expect(english).toContain("Start Here guide");
    expect(english).toContain("Not started yet");
    expect(english).toContain("Next step");
    expect(english).toContain("Try Quick jump");
    expect(english).toContain("Open Quick jump");
    expect(english).toContain("Open on Today");
  });

  test("shows progress and a direct destination action for a started guide", () => {
    onboarding = {
      data: response({ started: true, completedStepIds: ["quick_nav", "setup_health"] }),
    };
    const english = renderAdminInEnglish(renderCard());
    expectNoChineseText(english);
    expect(english).toContain("2 of 7 steps done");
    expect(english).toContain("Review payment methods");
    expect(english).toContain('href="/admin/payment-methods"');
    expect(english).toContain("Open");

    const chinese = renderAdminInChinese(renderCard());
    expect(chinese).toContain("已完成 2 / 7 步");
    expect(chinese).toContain("查看付款方式");
  });

  test("shows completed wording once every role step is visited", () => {
    onboarding = {
      data: response({
        started: true,
        completedStepIds: [
          "quick_nav",
          "setup_health",
          "payment_methods",
          "access_roles",
          "adoption_queue",
          "payment_exceptions",
          "content_review",
        ],
        allCompleted: true,
      }),
    };
    const english = renderAdminInEnglish(renderCard());
    expect(english).toContain("Key areas visited");
    expect(english).toContain("Dismiss the guide, or reopen it from Setup or Page Help.");
  });

  test("uses the staff step list for staff", () => {
    onboarding = { data: { ...response(), role: "staff", started: true } };
    const english = renderAdminInEnglish(renderCard("staff"));
    expect(english).toContain("0 of 5 steps done");
    expect(english).not.toContain("Compare team access");
  });
});
