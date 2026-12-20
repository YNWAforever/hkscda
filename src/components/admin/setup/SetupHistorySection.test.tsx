import { describe, expect, mock, test } from "bun:test";

import type { SetupHistoryResponse } from "../../../lib/admin/setupHistory";
import { renderAdminInChinese, renderAdminInEnglish, expectNoChineseText } from "../i18n/testing";

const realQuery = await import("@tanstack/react-query");
let history: Record<string, unknown> = {};
const observed = { enabled: undefined as boolean | undefined };
const observedEnabled = () => observed.enabled;

mock.module("@tanstack/react-query", () => ({
  ...realQuery,
  useQuery: (options: { queryKey: readonly unknown[]; enabled?: boolean }) => {
    if (options.queryKey[0] === "admin-setup-history") {
      observed.enabled = options.enabled;
      return history;
    }
    return { data: undefined };
  },
}));

const { SetupHistorySection } = await import("./SetupHistorySection");

const activeAdmin = {
  authUserId: "auth-admin",
  role: "admin" as const,
  status: "active" as const,
};

const response: SetupHistoryResponse = {
  checkedAt: "2026-12-20T12:00:00.000Z",
  complete: true,
  unavailableSources: [],
  items: [
    {
      id: "payment:p1",
      source: "payment_methods",
      action: "payment_method.updated",
      actorEmail: "admin@example.test",
      target: { kind: "payment_method", method: "fps", reference: "AAAAAA" },
      timestamp: "2026-12-20T02:30:00.000Z",
    },
    {
      id: "status:s1",
      source: "adoption_statuses",
      action: "adoption_status.created",
      actorEmail: "ops@example.test",
      target: {
        kind: "adoption_status",
        labelZh: "待聯絡",
        labelEn: "To contact",
        reference: "BBBBBB",
      },
      timestamp: "2026-12-20T01:30:00.000Z",
    },
    {
      id: "access:a1",
      source: "access",
      action: "access.role_changed",
      actorEmail: "admin@example.test",
      target: { kind: "access_account", role: "staff", reference: "CCCCCC" },
      timestamp: "2026-12-20T00:30:00.000Z",
    },
    {
      id: "policy:v1",
      source: "volunteer_policy",
      action: "volunteer_policy.version_saved",
      actorEmail: "admin@example.test",
      target: { kind: "volunteer_policy", reference: "DDDDDD" },
      timestamp: "2026-12-19T23:30:00.000Z",
    },
  ],
};

describe("Setup recent history", () => {
  test("renders bounded payment, status, access and policy history in English without Chinese", () => {
    history = { data: response };
    observed.enabled = undefined;
    const english = renderAdminInEnglish(<SetupHistorySection admin={activeAdmin} />);
    expect(observedEnabled()).toBe(true);
    expectNoChineseText(english);
    for (const text of [
      "Recent setup changes",
      "Filter by source",
      "All sources",
      "Show all 4",
      "Updated payment method",
      "FPS · #AAAAAA",
      "Created adoption status",
      "To contact · #BBBBBB",
      "Changed role",
      "Staff · #CCCCCC",
      "Saved volunteer policy version",
      "Volunteer policy version · #DDDDDD",
      "By admin@example.test",
      "20 Dec 2026 (Sun) 10:30",
      'href="/admin/payment-methods"',
      'href="/admin/coordinator/statuses"',
      'href="/admin/access"',
      'href="/admin/volunteers/settings"',
    ]) {
      expect(english, text).toContain(text);
    }
    expect(english).not.toContain("待聯絡");
  });

  test("renders the Chinese labels and Hong Kong time", () => {
    history = { data: response };
    const chinese = renderAdminInChinese(<SetupHistorySection admin={activeAdmin} />);
    expect(chinese).toContain("最近設定變更");
    expect(chinese).toContain("按來源篩選");
    expect(chinese).toContain("全部來源");
    expect(chinese).toContain("顯示全部 4 項");
    expect(chinese).toContain("更新付款方式");
    expect(chinese).toContain("待聯絡 · #BBBBBB");
    expect(chinese).toContain("2026年12月20日 (日) 10:30");
  });

  test("shows loading, empty, incomplete and error states without claiming false emptiness", () => {
    history = { isLoading: true };
    expect(renderAdminInEnglish(<SetupHistorySection admin={activeAdmin} />)).toContain(
      "Loading recent setup changes",
    );
    history = { data: { ...response, items: [] } };
    expect(renderAdminInEnglish(<SetupHistorySection admin={activeAdmin} />)).toContain(
      "No recent setup changes yet.",
    );
    history = {
      data: { ...response, complete: false, unavailableSources: ["access"] },
    };
    expect(renderAdminInEnglish(<SetupHistorySection admin={activeAdmin} />)).toContain(
      "Some setup sources could not be read",
    );
    history = { isError: true, error: new Error("history offline"), isFetching: false };
    const failed = renderAdminInEnglish(<SetupHistorySection admin={activeAdmin} />);
    expect(failed).toContain("Could not load");
    expect(failed).toContain("Retry");
    expect(failed).not.toContain("No recent setup changes yet.");
  });

  test("does not render or enable the history query for staff and treasurers", () => {
    history = { data: response };
    for (const role of ["staff", "treasurer"] as const) {
      observed.enabled = undefined;
      const markup = renderAdminInEnglish(
        <SetupHistorySection admin={{ authUserId: "auth-1", role, status: "active" }} />,
      );
      expect(markup).toBe("");
      expect(observedEnabled()).toBe(false);
    }
  });
});
