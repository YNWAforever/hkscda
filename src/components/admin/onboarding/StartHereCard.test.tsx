import { describe, expect, mock, test } from "bun:test";

import type { OnboardingResponse } from "../../../lib/admin/onboarding";
import { renderAdminInChinese, renderAdminInEnglish, expectNoChineseText } from "../i18n/testing";

const realQuery = await import("@tanstack/react-query");
const realRouter = await import("@tanstack/react-router");

type QueryState = Record<string, unknown>;
let identity: QueryState = {
  data: {
    admin: {
      id: "admin-1",
      authUserId: "auth-admin",
      email: "admin@example.test",
      role: "admin",
      status: "active",
    },
  },
};
let onboarding: QueryState = {};
const mutations: unknown[] = [];

mock.module("@tanstack/react-query", () => ({
  ...realQuery,
  useQueryClient: () => ({ setQueryData: () => {} }),
  useMutation: () => ({
    mutate: (value: unknown) => mutations.push(value),
    mutateAsync: async () => ({}),
    isPending: false,
    isError: false,
  }),
  useQuery: (options: { queryKey: readonly unknown[] }) =>
    options.queryKey[0] === "admin-me" ? identity : onboarding,
}));

mock.module("@tanstack/react-router", () => ({
  ...realRouter,
  useRouterState: ({ select }: { select: (state: unknown) => unknown }) =>
    select({ location: { pathname: "/admin/tasks", hash: "" } }),
}));

const { AdminQuickNavContext } = await import("../adminQuickNavContext");
const { StartHereCard } = await import("./StartHereCard");
const { onboardingCopy } = await import("./onboardingCopy");

function response(overrides: Partial<OnboardingResponse> = {}): OnboardingResponse {
  return {
    role: "admin",
    isNewAccount: true,
    started: false,
    completedStepIds: [],
    dismissed: false,
    allCompleted: false,
    ...overrides,
  };
}

function card(open: () => void = () => {}) {
  return (
    <AdminQuickNavContext.Provider value={{ open }}>
      <StartHereCard />
    </AdminQuickNavContext.Provider>
  );
}

describe("Start Here card", () => {
  test("shows a compact role guide, progress, next step and all steps in both languages", () => {
    identity = {
      data: {
        admin: {
          id: "admin-1",
          authUserId: "auth-admin",
          email: "admin@example.test",
          role: "admin",
          status: "active",
        },
      },
    };
    onboarding = { data: response({ completedStepIds: ["quick_nav", "setup_health"] }) };

    const english = renderAdminInEnglish(card());
    expectNoChineseText(english);
    expect(english).toContain("Admin Start Here");
    expect(english).toContain("2 of 7 steps done");
    expect(english).toContain("Next step");
    expect(english).toContain("Review payment methods");
    expect(english).toContain('href="/admin/payment-methods"');
    expect(english).toContain("Show all steps");
    expect(english).toContain("Dismiss guide");
    expect(english).toContain("Completed");

    const chinese = renderAdminInChinese(card());
    expect(chinese).toContain("管理員開始指南");
    expect(chinese).toContain("已完成 2 / 7 步");
    expect(chinese).toContain("查看付款方式");
    expect(chinese).toContain("關閉指南");
  });

  test("offers the Quick jump action for the first step and all-complete guidance", () => {
    onboarding = { data: response() };
    const english = renderAdminInEnglish(card());
    expect(english).toContain("Try Quick jump");
    expect(english).toContain("Press Ctrl / ⌘ K on any admin page");
    expect(english).toContain("Open Quick jump");

    onboarding = {
      data: response({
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
    const done = renderAdminInEnglish(card());
    expect(done).toContain("Key areas visited");
    expect(done).toContain("Dismiss the guide, or reopen it from Setup or Page Help.");
  });

  test("hides the guide for old unopened accounts and dismissed guides", () => {
    onboarding = {
      data: response({ isNewAccount: false, started: false }),
    };
    expect(renderAdminInEnglish(card())).toBe("");

    onboarding = {
      data: response({ started: true, dismissed: true }),
    };
    expect(renderAdminInEnglish(card())).toBe("");
  });

  test("shows a load failure with retry and no Chinese in English", () => {
    onboarding = {
      isError: true,
      error: new Error("could not load"),
      isFetching: false,
    };
    const english = renderAdminInEnglish(card());
    expectNoChineseText(english);
    expect(english).toContain("Could not load");
    expect(english).toContain("Retry");
  });

  test("keeps all step and role labels bilingual", () => {
    const labels = [
      ...Object.values(onboardingCopy.en.steps).flatMap((step) => [step.label, step.guidance]),
      onboardingCopy.en.heading("Admin"),
      onboardingCopy.en.recovery.description,
      onboardingCopy.en.recovery.open,
    ];
    expectNoChineseText(labels.join(" "));
  });
});
