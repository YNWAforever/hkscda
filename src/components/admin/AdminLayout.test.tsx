import { describe, expect, mock, test } from "bun:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ADMIN_NAV_ITEMS } from "./adminNav";
import { LoadFailure } from "./LoadFailure";
import { expectNoChineseText, renderAdminInChinese, renderAdminInEnglish } from "./i18n/testing";

const realRouter = await import("@tanstack/react-router");
const realQuery = await import("@tanstack/react-query");

let pathname = "/admin";
let role: "staff" | "treasurer" | "admin" | null = "admin";

type LinkProps = {
  children?: ReactNode;
  to: string;
  title?: string;
  className?: string;
  "aria-label"?: string;
  "aria-current"?: "page";
};

mock.module("@tanstack/react-router", () => ({
  ...realRouter,
  Link: ({
    children,
    to,
    title,
    className,
    "aria-label": ariaLabel,
    "aria-current": ariaCurrent,
  }: LinkProps) => (
    <a
      href={to}
      title={title}
      className={className}
      aria-label={ariaLabel}
      aria-current={ariaCurrent}
    >
      {children}
    </a>
  ),
  useNavigate: () => async () => {},
  useRouterState: ({ select }: { select: (state: unknown) => unknown }) =>
    select({ location: { pathname } }),
}));
mock.module("@tanstack/react-query", () => ({
  ...realQuery,
  useQueryClient: () => ({ clear: () => {} }),
  useMutation: () => ({
    mutate: () => {},
    mutateAsync: async () => {},
    isPending: false,
    isError: false,
  }),
  useQuery: () => ({
    data: role ? { admin: { email: "staff@example.org", role } } : undefined,
  }),
}));

const { AdminLayout } = await import("./AdminLayout");
const { AdminQuickNav } = await import("./AdminQuickNav");
const { getAdminNavigation } = await import("./adminNav");
const { readCollapsed } = await import("./sidebarPreference");

function layout(activeSection: Parameters<typeof AdminLayout>[0]["activeSection"] = "cat") {
  return (
    <AdminLayout activeSection={activeSection}>
      <p>page</p>
    </AdminLayout>
  );
}

// The language toggle names each language in its own language, so it keeps this one word.
const TOGGLE_WORD = "中文";

describe("AdminLayout", () => {
  test("marks the admin shell as Hong Kong Chinese before a language is chosen", () => {
    const markup = renderToStaticMarkup(layout());
    expect(markup).toContain('lang="zh-HK"');
    expect(markup).not.toContain('<div class="flex min-h-dvh" lang="en"');
  });

  test("shows the shell in Chinese, as before", () => {
    pathname = "/admin/applications";
    role = "admin";
    const markup = renderAdminInChinese(layout("applications"));
    for (const text of [
      "待辦總覽",
      "日常工作",
      "行政與內容",
      "系統設定",
      "動物管理",
      "領養管理",
      "捐款與助養",
      "登出",
    ]) {
      expect(markup).toContain(text);
    }
    expect(markup).toContain('aria-label="待辦總覽"');
    expect(markup).toContain('aria-label="後台主要導覽"');
    expect(markup).toContain('aria-label="導覽路徑"');
    expect(markup).toContain('aria-label="快速前往"');
    expect(markup).toContain('aria-haspopup="dialog"');
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain("手動建案");
  });

  describe("in English", () => {
    test("shows the navigation, the account menu and the page language without Chinese", () => {
      pathname = "/admin/applications";
      role = "admin";
      const markup = renderAdminInEnglish(layout("applications"));
      expectNoChineseText(markup, { allow: [TOGGLE_WORD] });
      expect(markup).toMatch(/<div class="flex min-h-dvh" lang="en"/);
      expect(markup).not.toContain('<div class="flex min-h-dvh" lang="zh-HK"');
      for (const text of [
        "Task overview",
        "Daily work",
        "Administration",
        "Setup",
        "Animal management",
        "Adoption management",
        "Donations and sponsorship",
        "System settings",
        "Sign out",
        "Collapse sidebar",
        "Admin primary navigation",
        "Workspace navigation",
        "Breadcrumb",
        "Manual intake",
      ]) {
        expect(markup, text).toContain(text);
      }
      expect(markup).toContain('aria-label="Task overview"');
      expect(markup).not.toContain("Log out");
    });

    test("offers an optional bilingual page guide without adding copy to every page", () => {
      role = "admin";
      pathname = "/admin/applications";
      const chinese = renderAdminInChinese(layout("applications"));
      expect(chinese).toContain("頁面說明");
      expect(chinese).toContain("如何使用此頁");
      expect(chinese).toContain("審閱申請、分派跟進人，並推動每個領養個案完成。");
      expect(chinese).toContain("在待辦總覽開啟開始指南");
      expect(chinese).toContain("<details");

      const english = renderAdminInEnglish(layout("applications"));
      expectNoChineseText(english, { allow: [TOGGLE_WORD] });
      expect(english).toContain("How this page works");
      expect(english).toContain("How to use this page");
      expect(english).toContain("Purpose");
      expect(english).toContain("Effect");
      expect(english).toContain("Open Start Here on Today");
    });

    test("shows every navigation destination without Chinese, for every role", () => {
      for (const adminRole of ["staff", "treasurer", "admin"] as const) {
        role = adminRole;
        for (const item of ADMIN_NAV_ITEMS) {
          pathname = item.to.split("?")[0];
          const markup = renderAdminInEnglish(layout(item.section));
          expectNoChineseText(markup, { allow: [TOGGLE_WORD] });
        }
      }
    });

    test("shows the volunteer workspace tabs and the sponsorship breadcrumb in English", () => {
      role = "admin";
      pathname = "/admin/volunteers/settings";
      const volunteers = renderAdminInEnglish(layout("volunteers"));
      expectNoChineseText(volunteers, { allow: [TOGGLE_WORD] });
      expect(volunteers).toContain("Volunteers and internships");
      expect(volunteers).toContain("Volunteer policy settings");

      pathname = "/admin/sponsorships";
      const sponsorship = renderAdminInEnglish(layout("payments"));
      expectNoChineseText(sponsorship, { allow: [TOGGLE_WORD] });
      expect(sponsorship).toContain("Sponsorship payments and matching");
    });

    test("shows the four content hub tabs instead of the page-manager list", () => {
      role = "admin";
      pathname = "/admin/content/pages";
      const markup = renderAdminInEnglish(layout("content"));
      expectNoChineseText(markup, { allow: [TOGGLE_WORD] });
      for (const text of [
        "Workspace navigation",
        "Pages",
        "Library",
        "Review queue",
        "Site content",
      ]) {
        expect(markup, text).toContain(text);
      }
      expect(markup).toContain('href="/admin/content/pages"');
      expect(markup).toContain('href="/admin/content/library"');
      expect(markup).toContain('href="/admin/content/site"');
      expect(markup).toContain('href="/admin/content"');
      expect(markup).not.toContain("Adoption information");
      expect(markup).not.toContain("Maintain website content");
    });

    test("orders the adoption workspace tabs for daily work", () => {
      role = "admin";
      pathname = "/admin/applications";
      const markup = renderAdminInEnglish(layout("applications"));
      const start = markup.indexOf('aria-label="Workspace navigation"');
      const nav = markup.slice(start, markup.indexOf("</nav>", start));
      expect([...nav.matchAll(/>([^<>]+)<\/a>/g)].map((match) => match[1])).toEqual([
        "Applications",
        "Inbox",
        "Tasks",
        "Manual intake",
        "Adopters",
        "Reports",
      ]);
    });

    test("links the payments workspace to the dedicated Payments page", () => {
      role = "treasurer";
      pathname = "/admin/payments";
      const markup = renderAdminInEnglish(layout("payments"));
      expect(markup).toContain('href="/admin/payments"');
      expect(markup).toContain("Donations and sponsorship</a>");
      expect(markup).toMatch(/aria-current="page"[^>]*>Payments<\/a>/);
    });

    test("gives a forbidden failure on the page a link to the first page the role can open", () => {
      pathname = "/admin";
      const forbidden = Object.assign(new Error("no"), { status: 403 });
      const page = (
        <AdminLayout activeSection="cat">
          <LoadFailure error={forbidden} onRetry={() => {}} />
        </AdminLayout>
      );
      role = "treasurer";
      expect(renderAdminInEnglish(page)).toContain('href="/admin/payments"');
      role = "staff";
      expect(renderAdminInEnglish(page)).toContain('href="/admin?section=cat"');
      // Until the identity is known the line stands without a link to a guess.
      role = null;
      const unknown = renderAdminInEnglish(page);
      expect(unknown).toContain(
        "You don&#x27;t have access to this. Go to a page your role can open.",
      );
      expect(unknown).not.toContain('href="/admin?section=');
    });

    test("draws one breadcrumb: group, destination and the record the page names", () => {
      role = "admin";
      pathname = "/admin/supporters/abc";
      const named = renderAdminInEnglish(
        <AdminLayout activeSection="supporters" recordName="Chan Tai Man">
          <p>page</p>
        </AdminLayout>,
      );
      expect(named.match(/aria-label="Breadcrumb"/g)).toHaveLength(1);
      expect(named).toContain('href="/admin/payments"');
      expect(named).toContain("Donations and sponsorship</a>");
      expect(named).toContain('href="/admin/supporters"');
      expect(named).toContain("Supporters</a>");
      expect(named).toContain('aria-current="page"');
      expect(named).toContain("Chan Tai Man</span>");
    });

    test("ends the breadcrumb at the destination when the record has no name", () => {
      role = "admin";
      pathname = "/admin/supporters/abc";
      for (const recordName of [undefined, null, "", "   "]) {
        const markup = renderAdminInEnglish(
          <AdminLayout activeSection="supporters" recordName={recordName}>
            <p>page</p>
          </AdminLayout>,
        );
        expect(markup, String(recordName)).toContain('aria-current="page"');
        expect(markup, String(recordName)).toContain("Supporters</span>");
        expect(markup).not.toContain("undefined");
      }
    });

    test("shows the breadcrumb in Chinese with the same trail", () => {
      role = "admin";
      pathname = "/admin/supporters/abc";
      const markup = renderAdminInChinese(
        <AdminLayout activeSection="supporters" recordName="陳大文">
          <p>page</p>
        </AdminLayout>,
      );
      expect(markup).toContain('aria-label="導覽路徑"');
      expect(markup).toContain("陳大文</span>");
      expect(markup).toContain(">支持者</a>");
    });

    test("names the group without a link while the role is unknown", () => {
      role = null;
      pathname = "/admin/supporters/abc";
      const markup = renderAdminInEnglish(
        <AdminLayout activeSection="supporters">
          <p>page</p>
        </AdminLayout>,
      );
      expect(markup).toContain("<span");
      expect(markup).toContain("Donations and sponsorship</span>");
      expect(markup).not.toContain('href="/admin/payments"');
    });

    test("owns the page's only main landmark", () => {
      role = "admin";
      pathname = "/admin/applications";
      const markup = renderAdminInEnglish(layout("applications"));
      expect(markup.match(/<main/g)).toHaveLength(1);
    });

    test("gives the task overview link the same active treatment as other destinations", () => {
      role = "admin";
      pathname = "/admin/tasks";
      const markup = renderAdminInEnglish(layout("tasks"));
      expect(markup).toMatch(
        /class="[^"]*bg-\[var\(--color-panel-2\)\][^"]*"[^>]*aria-current="page"/,
      );
    });

    test("shows a signed-out shell without Chinese", () => {
      role = null;
      pathname = "/admin";
      const markup = renderAdminInEnglish(layout());
      expectNoChineseText(markup, { allow: [TOGGLE_WORD] });
      expect(markup).toContain("Sign out");
    });
  });
});

describe("AdminQuickNav", () => {
  test("searches only the destinations the current role can open", () => {
    role = "treasurer";
    const { groups } = getAdminNavigation("treasurer", "/admin", "payments");
    const markup = renderAdminInEnglish(
      <AdminQuickNav
        open
        onOpenChange={() => {}}
        groups={groups}
        admin={{ authUserId: "staff-1", role: "treasurer", status: "active" }}
      />,
    );
    expectNoChineseText(markup);
    expect(markup).toContain('id="admin-quick-nav-dialog"');
    expect(markup).toContain('role="dialog"');
    expect(markup).toContain("Quick jump");
    expect(markup).toContain('placeholder="Search tasks, pages, settings or records…"');
    for (const heading of ["Do next", "Review", "Settings"]) {
      expect(markup, heading).toContain(heading);
    }
    expect(markup).toContain("Task overview");
    expect(markup).toContain("All workspaces");
    expect(markup).toContain("Action Center");
    expect(markup).toContain('href="/admin/operations"');
    expect(markup).toContain("Payments");
    expect(markup).not.toContain("Access management");
    expect(markup).not.toContain("Adoption information");
  });

  test("shows content hub entries and role-allowed shortcuts for admins", () => {
    role = "admin";
    const { groups } = getAdminNavigation("admin", "/admin/tasks", "tasks");
    const markup = renderAdminInEnglish(
      <AdminQuickNav
        open
        onOpenChange={() => {}}
        groups={groups}
        admin={{ authUserId: "admin-1", role: "admin", status: "active" }}
      />,
    );
    expectNoChineseText(markup);
    for (const text of [
      "Shortcuts",
      "Add animal",
      "Manual intake",
      "Add content",
      "Pages",
      "Library",
      "Review queue",
      "Site content",
      "Adoption information",
      "Home page partner logos",
      "Access management",
    ]) {
      expect(markup, text).toContain(text);
    }
    expect(markup).toContain('href="/admin/content/pages"');
    expect(markup).toContain('href="/admin/content/library"');
    expect(markup).toContain('href="/admin/content/site"');
    expect(markup).toContain('href="/admin/content/adoption"');
    expect(markup).toContain('href="/admin/site/partner-logos"');
  });
});

describe("sidebar collapse preference", () => {
  const globals = globalThis as unknown as { window?: unknown };

  test("a collapsed sidebar renders collapsed on its first paint", () => {
    // Read in an effect, every navigation re-expanded it and animated it shut again.
    globals.window = { localStorage: { getItem: () => "1" } };
    try {
      expect(readCollapsed()).toBe(true);
      expect(renderToStaticMarkup(layout())).toContain("w-16");
    } finally {
      delete globals.window;
    }
  });

  test("blocked storage leaves the sidebar expanded instead of failing the page", () => {
    globals.window = {
      localStorage: {
        getItem: () => {
          throw new Error("SecurityError");
        },
      },
    };
    try {
      expect(readCollapsed()).toBe(false);
    } finally {
      delete globals.window;
    }
  });
});
