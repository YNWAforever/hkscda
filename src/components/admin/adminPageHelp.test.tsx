import { describe, expect, test } from "bun:test";

import { AdminPageHelp } from "./AdminPageHelp";
import { resolveAdminPageHelpKey } from "./adminPageHelpKey";
import { adminPageHelpCopy } from "./adminPageHelpCopy";
import {
  expectNoChineseInCopy,
  expectNoChineseText,
  renderAdminInChinese,
  renderAdminInEnglish,
} from "./i18n/testing";

describe("admin contextual page help", () => {
  test("English copy has no Chinese", () => {
    expectNoChineseInCopy(adminPageHelpCopy.en);
  });

  test("resolves the help topic from the current workspace and special routes", () => {
    expect(resolveAdminPageHelpKey({ pathname: "/admin/tasks", activeGroupId: null })).toBe(
      "tasks",
    );
    expect(resolveAdminPageHelpKey({ pathname: "/admin/operations", activeGroupId: null })).toBe(
      "operations",
    );
    expect(resolveAdminPageHelpKey({ pathname: "/admin/setup", activeGroupId: "system" })).toBe(
      "setup",
    );
    expect(resolveAdminPageHelpKey({ pathname: "/admin/access", activeGroupId: "system" })).toBe(
      "access",
    );
    expect(
      resolveAdminPageHelpKey({ pathname: "/admin/payment-methods", activeGroupId: "system" }),
    ).toBe("payments");
    expect(
      resolveAdminPageHelpKey({ pathname: "/admin/coordinator/statuses", activeGroupId: "system" }),
    ).toBe("adoptions");
    expect(
      resolveAdminPageHelpKey({
        pathname: "/admin/volunteers/settings",
        activeGroupId: "volunteers",
      }),
    ).toBe("volunteers");
    expect(resolveAdminPageHelpKey({ pathname: "/admin/faq", activeGroupId: "promotion" })).toBe(
      "content",
    );
    expect(resolveAdminPageHelpKey({ pathname: "/admin", activeGroupId: "animals" })).toBe(
      "animals",
    );
    expect(
      resolveAdminPageHelpKey({ pathname: "/admin/access-denied", activeGroupId: null }),
    ).toBeNull();
  });

  test("renders a compact English disclosure with purpose, main action and effect", () => {
    const markup = renderAdminInEnglish(<AdminPageHelp helpKey="payments" />);
    expectNoChineseText(markup);
    expect(markup).toContain("<details");
    expect(markup).toContain("<summary");
    expect(markup).toContain("How this page works");
    expect(markup).toContain("How to use this page");
    expect(markup).toContain("Purpose");
    expect(markup).toContain("Main action");
    expect(markup).toContain("Effect");
    expect(markup).toContain(
      "Reconcile donations, manual payments, sponsorship proofs and receipts.",
    );
  });

  test("renders the Chinese disclosure and omits itself when no topic applies", () => {
    const markup = renderAdminInChinese(<AdminPageHelp helpKey="volunteers" />);
    expect(markup).toContain("頁面說明");
    expect(markup).toContain("如何使用此頁");
    expect(markup).toContain("主要操作");
    expect(renderAdminInEnglish(<AdminPageHelp helpKey={null} />)).toBe("");
  });
});
