import { describe, expect, test } from "bun:test";

import {
  collectCopyStrings,
  expectNoChineseInCopy,
  expectNoChineseText,
  renderAdminInChinese,
  renderAdminInEnglish,
} from "../i18n/testing";

// The mocks and the fixtures are in volunteerKit.test.support.tsx; it must load before a screen does.
const kit = await import("./volunteerKit.test.support");
const { VolunteerAdminShell } = await import("../VolunteerAdminShell");
const { VOLUNTEER_WORKSPACE_PAGES, getVolunteerNavigation } = await import("../volunteerWorkspace");
const { volunteerWorkspaceCopy } = await import("../volunteerWorkspaceCopy");
const { VolunteerOverview } = await import("./VolunteerOverview");
const { volunteerOverviewCopy } = await import("./volunteerOverviewCopy");
const { WorkflowSections } = await import("./WorkflowSections");

// The language toggle names each language in its own language, so it keeps this one word.
const TOGGLE_WORD = "中文";
const { FIXTURE } = kit;

function shell(pathname: string, props: Record<string, unknown> = {}) {
  kit.state.pathname = pathname;
  return <VolunteerAdminShell {...props}>{<p>page body</p>}</VolunteerAdminShell>;
}

describe("the volunteer shell in English", () => {
  test("shows the four workspace tabs and the active tab's pages", () => {
    kit.state.role = "admin";
    const markup = renderAdminInEnglish(shell("/admin/volunteers/people"));
    expectNoChineseText(markup, { allow: [TOGGLE_WORD] });
    for (const text of [
      "Skip to page content",
      "Volunteer operations",
      "Today",
      "Schedule",
      "People",
      "Settings",
      "Workspace navigation",
      "Workspace pages",
      "Volunteer directory",
      "Identity and qualification verification",
      "Group enquiries",
      "Internships",
      "Breadcrumb",
    ]) {
      expect(markup, text).toContain(text);
    }
  });

  test("keeps the policy pages behind the Settings tab and its Advanced tools disclosure", () => {
    kit.state.role = "admin";
    const markup = renderAdminInEnglish(shell("/admin/volunteers/settings"));
    expectNoChineseText(markup, { allow: [TOGGLE_WORD] });
    for (const text of [
      "Session policy",
      "Daily quota",
      "Advanced tools",
      "Tier assessment",
      "Venues and qualifications",
      "Policy simulation",
    ]) {
      expect(markup, text).toContain(text);
    }
    expect(markup).toMatch(/<details[^>]*>\s*<summary[^>]*>Advanced tools<\/summary>/);
  });

  test("shows staff the three operational tabs without settings or policy tools", () => {
    kit.state.role = "staff";
    const markup = renderAdminInEnglish(shell("/admin/volunteers"));
    expectNoChineseText(markup, { allow: [TOGGLE_WORD] });
    expect(markup).toContain("Today");
    expect(markup).toContain("Schedule");
    expect(markup).toContain("People");
    expect(markup).not.toContain(">Settings<");
    expect(markup).not.toContain("Session policy");
    expect(markup).not.toContain("Advanced tools");
    expect(markup).not.toContain("Policy simulation");
    kit.state.role = "admin";
  });

  test("draws one breadcrumb, the layout's, and ends it at the page that opens a detail page", () => {
    kit.state.role = "admin";
    const person = renderAdminInEnglish(shell("/admin/volunteers/people/abc"));
    expectNoChineseText(person, { allow: [TOGGLE_WORD] });
    // The record has not loaded, so the trail stops at the directory instead of naming a person.
    expect(person.match(/aria-label="Breadcrumb"/g)).toHaveLength(1);
    expect(person).toContain("Volunteer directory</span>");
    const registration = renderAdminInEnglish(shell("/admin/volunteers/registrations/xyz"));
    expectNoChineseText(registration, { allow: [TOGGLE_WORD] });
    expect(registration.match(/aria-label="Breadcrumb"/g)).toHaveLength(1);
    expect(registration).toContain("Activities and registrations</span>");
  });

  test("gives the shell's pages one h1 at most: the shell writes it only when the page asks", () => {
    kit.state.role = "admin";
    const plain = renderAdminInEnglish(shell("/admin/volunteers/tasks"));
    expect(plain).not.toContain("<h1");
    const asked = renderAdminInEnglish(shell("/admin/volunteers/people", { intro: "people" }));
    expect(asked.match(/<h1/g)).toHaveLength(1);
  });

  test("writes the heading and the line of the directory and the person page itself", () => {
    const people = renderAdminInEnglish(shell("/admin/volunteers/people", { intro: "people" }));
    expectNoChineseText(people, { allow: [TOGGLE_WORD] });
    expect(people).toContain("<h1>Volunteer directory</h1>");
    expect(people).toContain(
      "<p>Find volunteer profiles, verify qualifications and see registrations and service records.</p>",
    );
    const person = renderAdminInEnglish(shell("/admin/volunteers/people/abc", { intro: "person" }));
    expect(person).toContain("<h1>Volunteer details</h1>");
    expect(person).toContain(
      "<p>Handle volunteer service from the recorded profile, evidence and facts.</p>",
    );
  });

  test("shows a heading, a line and actions the page gives as they are", () => {
    const markup = renderAdminInEnglish(
      shell("/admin/volunteers/settings", {
        title: FIXTURE.activity,
        description: FIXTURE.note,
        actions: <button>Save</button>,
      }),
    );
    expectNoChineseText(markup, { allow: [TOGGLE_WORD, FIXTURE.activity, FIXTURE.note] });
    expect(markup).toContain(`<h1>${FIXTURE.activity}</h1>`);
    expect(markup).toContain(`<p>${FIXTURE.note}</p>`);
    expect(markup).toContain("<button>Save</button>");
  });

  test("has an English label and description for every page, and they differ from the Chinese", () => {
    for (const page of VOLUNTEER_WORKSPACE_PAGES) {
      const en = volunteerWorkspaceCopy.en.pages[page.id];
      const zh = volunteerWorkspaceCopy.zh.pages[page.id];
      expect(en.label.length, page.id).toBeGreaterThan(2);
      expect(en.description.endsWith("."), page.id).toBe(true);
      expect(en.label).not.toBe(zh.label);
    }
    expectNoChineseInCopy(volunteerWorkspaceCopy.en);
    expect(getVolunteerNavigation("admin")).toHaveLength(13);
  });

  test("keeps the Chinese shell as it was", () => {
    kit.state.role = "admin";
    const markup = renderAdminInChinese(shell("/admin/volunteers/people", { intro: "people" }));
    for (const text of [
      "跳至頁面內容",
      "義工營運中心",
      ">今日<",
      ">排班<",
      ">人員<",
      ">設定<",
      "工作區導覽",
      "工作區頁面",
      "導覽路徑",
      "<h1>義工名冊</h1>",
      "<p>查找義工身份、核實資格，並查看報名與服務紀錄。</p>",
    ]) {
      expect(markup, text).toContain(text);
    }
    expect(
      renderAdminInChinese(shell("/admin/volunteers/people/abc", { intro: "person" })),
    ).toContain("<h1>義工個人詳情</h1>");
    kit.state.role = "staff";
    const staff = renderAdminInChinese(shell("/admin/volunteers"));
    expect(staff).toContain(">今日<");
    expect(staff).not.toContain(">設定<");
    kit.state.role = "admin";
  });

  test("names the numbered links of a page in the language of the page", () => {
    const sections = [{ id: "a", label: "First" }];
    expect(renderAdminInEnglish(<WorkflowSections sections={sections} />)).toContain(
      'aria-label="Steps on this page"',
    );
    expect(renderAdminInChinese(<WorkflowSections sections={sections} />)).toContain(
      'aria-label="本頁步驟"',
    );
    expect(
      renderAdminInEnglish(<WorkflowSections sections={sections} label="Own label" />),
    ).toContain('aria-label="Own label"');
  });
});

const coverage = (state: string, extra: Record<string, unknown> = {}) => ({
  state,
  from: "2026-10-09",
  to: "2026-10-22",
  centre: "all",
  scheduledSlots: 10,
  publishedSlots: 7,
  unpublishedSlots: 2,
  missingSlots: 1,
  offDays: 3,
  inapplicableDays: 1,
  nextApprovedAt: "2026-10-12T02:00:00Z",
  blockers: [],
  ...extra,
});
const emptyCoverage = (state: string) =>
  coverage(state, {
    scheduledSlots: null,
    publishedSlots: null,
    unpublishedSlots: null,
    missingSlots: null,
    offDays: null,
    inapplicableDays: null,
    nextApprovedAt: null,
  });
// Calendar summaries use the bulk-list contract: approved + policy_version_id.
const todaySession = (over: Record<string, unknown> = {}) => ({
  id: "session-1",
  title: FIXTURE.activity,
  starts_at: "2026-10-09T01:00:00Z",
  ends_at: "2026-10-09T04:00:00Z",
  location: FIXTURE.location,
  status: "published",
  policy_version_id: "policy-1",
  approved: 6,
  capacity: 12,
  shortages: [] as { role: string; missing: number }[],
  ...over,
});
const blockers = [
  { date: "2026-10-10", templateKey: "t1", policyName: FIXTURE.template, reason: "missing" },
  { date: "2026-10-11", templateKey: "t2", policyName: FIXTURE.template, reason: "unpublished" },
  {
    date: "2026-10-12",
    templateKey: "t3",
    policyName: FIXTURE.template,
    reason: "policy_inapplicable",
  },
];
const FIXTURE_ALLOW = [FIXTURE.activity, FIXTURE.location, FIXTURE.role, FIXTURE.template];

describe("the volunteer overview in English", () => {
  const full = {
    "volunteer-overview": kit.ok({
      date: "2026-10-09",
      counts: { pendingProfiles: 3, pendingRegistrations: 5, todayActivities: 2 },
      coverage: {
        centres: ["cat", "dog", "adoption", "mystery_shelter"],
        next14: coverage("covered", { blockers }),
        next30: coverage("attention", { blockers: blockers.slice(0, 1), nextApprovedAt: null }),
      },
    }),
    "volunteer-calendar": kit.ok({
      activities: [
        todaySession({ shortages: [{ role: FIXTURE.role, missing: 2 }] }),
        todaySession({ id: "session-2", policy_version_id: null, ends_at: null }),
        todaySession({ id: "session-3" }),
        todaySession({ id: "session-4", status: "draft", title: "should not show" }),
      ],
      truncated: true,
    }),
  };

  test("reuses recent overview reads on a quick return and keeps the existing refresh interval", async () => {
    kit.state.queryOptionsByKey = {};
    kit.withQueries(full, () => {
      renderAdminInChinese(<VolunteerOverview />);
    });

    const overviewOptions = kit.state.queryOptionsByKey["volunteer-overview"];
    const calendarOptions = kit.state.queryOptionsByKey["volunteer-calendar"];
    expect(overviewOptions?.staleTime).toBe(30_000);
    expect(calendarOptions?.staleTime).toBe(30_000);
    expect(overviewOptions?.refetchInterval).toBe(30_000);
    expect(calendarOptions?.refetchInterval).toBe(30_000);

    const { QueryClient } = await import("@tanstack/react-query");
    const client = new QueryClient();
    let overviewReads = 0;
    let calendarReads = 0;
    try {
      const overviewKey = overviewOptions?.queryKey as readonly unknown[];
      const calendarKey = calendarOptions?.queryKey as readonly unknown[];
      await client.fetchQuery({
        queryKey: overviewKey,
        queryFn: async () => ({ read: ++overviewReads }),
        staleTime: overviewOptions?.staleTime as number,
      });
      await client.fetchQuery({
        queryKey: overviewKey,
        queryFn: async () => ({ read: ++overviewReads }),
        staleTime: overviewOptions?.staleTime as number,
      });
      await client.fetchQuery({
        queryKey: calendarKey,
        queryFn: async () => ({ read: ++calendarReads }),
        staleTime: calendarOptions?.staleTime as number,
      });
      await client.fetchQuery({
        queryKey: calendarKey,
        queryFn: async () => ({ read: ++calendarReads }),
        staleTime: calendarOptions?.staleTime as number,
      });
      expect(overviewReads).toBe(1);
      expect(calendarReads).toBe(1);
    } finally {
      client.clear();
    }
  });

  test("shows the figures, the coverage, today's sessions and the links without Chinese", () => {
    kit.withQueries(full, () => {
      const markup = renderAdminInEnglish(<VolunteerOverview />);
      expectNoChineseText(markup, { allow: FIXTURE_ALLOW });
      for (const text of [
        "9 Oct 2026 (Fri) · Hong Kong time",
        ">Volunteer operations</h1>",
        "Find a volunteer",
        "Volunteers awaiting verification",
        "Registrations awaiting approval",
        "Sessions starting today",
        "Service coverage for the next 14 and 30 days",
        "Cat shelter",
        "Dog shelter",
        "Adoption day",
        "Other venue",
        "Next 14 days",
        "Next 30 days",
        "Published sessions are in place",
        "Some sessions need attention",
        "Scheduled sessions",
        "Unpublished or no policy linked",
        "Days without a policy",
        "Next published session: 12 Oct 2026 (Mon) 10:00",
        "No approved date for the next service yet.",
        "10 Oct 2026 (Sat) · " + FIXTURE.template + ": Session not created yet",
        "11 Oct 2026 (Sun) · " + FIXTURE.template + ": Not published yet",
        "12 Oct 2026 (Mon) · " + FIXTURE.template + ": Policy not linked or not applicable",
        "Today&#x27;s service schedule",
        "09:00–12:00",
        "09:00–To be confirmed",
        FIXTURE.role + " needs 2 more people",
        "6 confirmed · session capacity 12",
        "No policy is linked, so role shortfalls are not worked out.",
        "Minimum places for every role are met",
        "There is a lot of data, so only some records are shown here.",
        "Find every volunteer",
        "Follow up unfinished work",
      ]) {
        expect(markup, text).toContain(text);
      }
      expect(markup).not.toContain("should not show");
      expect(markup).not.toContain("Could not load");
      // A venue an admin added has no English name, so the stored key is not shown as a label.
      expect(markup).not.toContain(">mystery_shelter<");
      expect(markup).toContain('value="mystery_shelter">Other venue</option>');
    });
  });

  test("tells several venues without a name apart in the venue list, and keeps the key in Chinese", () => {
    const two = {
      ...full,
      "volunteer-overview": kit.ok({
        date: "2026-10-09",
        counts: { pendingProfiles: 3, pendingRegistrations: 5, todayActivities: 2 },
        coverage: {
          centres: ["cat", "mystery_a", "mystery_b"],
          next14: coverage("covered"),
          next30: coverage("covered"),
        },
      }),
    };
    kit.withQueries(two, () => {
      const markup = renderAdminInEnglish(<VolunteerOverview />);
      expect(markup).toContain(">Other venue 1</option>");
      expect(markup).toContain(">Other venue 2</option>");
      expect(markup).toContain(">Cat shelter</option>");
      expect(markup).not.toContain("mystery_a<");
      const zh = renderAdminInChinese(<VolunteerOverview />);
      expect(zh).toContain(">mystery_a</option>");
      expect(zh).toContain(">貓舍</option>");
      expect(zh).not.toContain("Other venue");
    });
  });

  test("shows scheduling setup separately from a healthy job with a role-appropriate action", () => {
    const queries = {
      "volunteer-overview": kit.ok({
        date: "2026-10-09",
        counts: { pendingProfiles: 3, pendingRegistrations: 0, todayActivities: 0 },
        coverage: {
          centres: [],
          next14: emptyCoverage("no_approved_policy"),
          next30: emptyCoverage("no_approved_policy"),
        },
        runtimeHealth: { state: "healthy", lastSuccessAt: "2026-10-09T01:00:00Z" },
      }),
      "volunteer-calendar": kit.ok({ activities: [] }),
    };
    const previousRole = kit.state.role;
    try {
      kit.withQueries(queries, () => {
        kit.state.role = "admin";
        const admin = renderAdminInEnglish(<VolunteerOverview />);
        expect(admin).toContain("Scheduling needs setup");
        expect(admin).toContain('href="/admin/volunteers/settings"');
        expect(admin).not.toContain("Ask an administrator");
        expect(admin.indexOf("Volunteers awaiting verification")).toBeLessThan(
          admin.indexOf(volunteerOverviewCopy.en.jobHealth.title),
        );
        expect(admin).toContain("<details");

        kit.state.role = "staff";
        const staff = renderAdminInEnglish(<VolunteerOverview />);
        expect(staff).toContain("Ask an administrator to approve the scheduling policy.");
        expect(staff).not.toContain('href="/admin/volunteers/settings"');
      });
    } finally {
      kit.state.role = previousRole;
    }
  });

  test("says when a figure or the coverage could not be read, with a retry", () => {
    kit.withQueries(
      {
        "volunteer-overview": kit.ok({
          date: "2026-10-09",
          counts: { pendingProfiles: null, pendingRegistrations: 0, todayActivities: null },
          coverage: null,
        }),
        "volunteer-calendar": kit.failed(),
      },
      () => {
        const markup = renderAdminInEnglish(<VolunteerOverview />);
        expectNoChineseText(markup);
        expect(markup).toContain("Could not load this figure");
        expect(markup).toContain("Some figures could not be loaded. <button");
        expect(markup).toContain(">Retry figures</button>");
        expect(markup).toContain("Could not load today&#x27;s sessions.");
        expect(markup).toContain(">Reload</button>");
        expect(markup).toContain("Do not treat an unknown figure as zero sessions.");
        expect(markup).toContain("Refresh the page to try again.");
        expect(markup).not.toContain("Scheduling needs setup");
      },
    );
  });

  test("guides admins to the first session preview and gives staff a referral", () => {
    const queries = {
      "volunteer-overview": kit.ok({
        date: "2026-10-09",
        counts: { pendingProfiles: 3, pendingRegistrations: 0, todayActivities: 0 },
        coverage: {
          centres: ["cat"],
          next14: coverage("attention", { publishedSlots: 0 }),
          next30: coverage("attention", { publishedSlots: 0 }),
        },
      }),
      "volunteer-calendar": kit.ok({ activities: [] }),
    };
    const previousRole = kit.state.role;
    try {
      kit.withQueries(queries, () => {
        kit.state.role = "admin";
        const admin = renderAdminInEnglish(<VolunteerOverview />);
        expect(admin).toContain("Approved policy is in place. Sessions are pending");
        expect(admin).toContain('href="/admin/volunteers/settings#shift-publication"');
        expect(admin).not.toContain("Scheduling needs setup");
        kit.state.role = "staff";
        const staff = renderAdminInEnglish(<VolunteerOverview />);
        expect(staff).toContain("Ask an administrator to schedule a session.");
        expect(staff).not.toContain('href="/admin/volunteers/settings#shift-publication"');
      });
    } finally {
      kit.state.role = previousRole;
    }
  });

  test("describes each state of the coverage, and shows nothing for a period it knows nothing about", () => {
    kit.withQueries(
      {
        "volunteer-overview": kit.ok({
          date: "2026-10-09",
          counts: { pendingProfiles: 1, pendingRegistrations: 1, todayActivities: 1 },
          coverage: {
            centres: [],
            next14: emptyCoverage("off_day"),
            next30: emptyCoverage("no_approved_policy"),
          },
        }),
        "volunteer-calendar": kit.ok({ activities: [] }),
      },
      () => {
        const markup = renderAdminInEnglish(<VolunteerOverview />);
        expectNoChineseText(markup);
        expect(markup).toContain("The selected dates are rest days or closed for service");
        expect(markup).toContain(
          "No approved policy, so the sessions that should open cannot be worked out",
        );
        expect(markup).not.toContain("Scheduled sessions");
        expect(markup).toContain("No published sessions today.");
        expect(markup).toContain("View activities and registrations");
      },
    );
    kit.withQueries(
      {
        "volunteer-overview": kit.ok({
          date: "2026-10-09",
          counts: { pendingProfiles: 1, pendingRegistrations: 1, todayActivities: 1 },
          coverage: {
            centres: [],
            next14: emptyCoverage("policy_inapplicable"),
            next30: emptyCoverage("unavailable"),
          },
        }),
        "volunteer-calendar": { isLoading: true },
      },
      () => {
        const markup = renderAdminInEnglish(<VolunteerOverview />);
        expect(markup).toContain("No policy applies on some dates");
        expect(markup).toContain("Coverage data is not available at the moment");
        expect(markup).toContain("Loading today&#x27;s sessions…");
      },
    );
    kit.withQueries({}, () => {
      const markup = renderAdminInEnglish(<VolunteerOverview />);
      expectNoChineseText(markup);
      expect(markup).toContain("Loading service coverage…");
    });
  });

  test("writes counts with thousands separators in English only", () => {
    const big = {
      "volunteer-overview": kit.ok({
        date: "2026-10-09",
        counts: { pendingProfiles: 12345, pendingRegistrations: 1, todayActivities: 1 },
        coverage: {
          centres: [],
          next14: coverage("covered", { scheduledSlots: 1234, publishedSlots: 1000 }),
          next30: coverage("covered"),
        },
      }),
      "volunteer-calendar": kit.ok({
        activities: [todaySession({ approved: 1500, capacity: 2000 })],
      }),
    };
    kit.withQueries(big, () => {
      const english = renderAdminInEnglish(<VolunteerOverview />);
      for (const text of ["12,345", "1,234", "1,000", "1,500 confirmed · session capacity 2,000"]) {
        expect(english, text).toContain(text);
      }
      const chinese = renderAdminInChinese(<VolunteerOverview />);
      for (const text of [">12345<", ">1234<", ">1000<", "1500 人已確認 · 場次容量 2000"]) {
        expect(chinese, text).toContain(text);
      }
      expect(chinese).not.toContain("12,345");
    });
  });

  test("has English text for every state and blocker, and for each string in the copy", () => {
    expectNoChineseInCopy(volunteerOverviewCopy.en);
    for (const key of Object.keys(volunteerOverviewCopy.zh.states)) {
      expect(
        volunteerOverviewCopy.en.states[key as keyof typeof volunteerOverviewCopy.en.states],
      ).toBeTruthy();
    }
    expect(collectCopyStrings(volunteerOverviewCopy.en).length).toBeGreaterThan(40);
  });

  test("shows labeled run times and sanitized diagnostics in both languages", () => {
    kit.withQueries(
      {
        "volunteer-calendar": kit.ok({ activities: [] }),
        "volunteer-overview": kit.ok({
          date: "2026-10-25",
          counts: { pendingProfiles: 0, pendingRegistrations: 0, todayActivities: 0 },
          runtimeHealth: {
            state: "degraded",
            consecutiveFailures: 2,
            lastSuccessAt: "2026-10-25T00:15:00Z",
            lastFailureAt: "2026-10-25T02:15:00Z",
            diagnostic: { code: "42501", stage: "generate", since: "2026-10-25T01:15:00Z" },
          },
        }),
      },
      () => {
        const en = renderAdminInEnglish(<VolunteerOverview />);
        expectNoChineseText(en);
        expect(en).toContain("Last successful run:");
        expect(en).toContain("Latest failed run:");
        expect(en).toContain("2 consecutive runs failed");
        expect(en).toContain("Error code: 42501");
        expect(en).toContain("Failed stage: Session generation");
        expect(en).toContain("Consecutive failures are recorded from at least");
        const zh = renderAdminInChinese(<VolunteerOverview />);
        expect(zh).toContain("上次成功：");
        expect(zh).toContain("最近失敗：");
        expect(zh).toContain("錯誤代碼：42501");
        expect(zh).toContain("失敗階段：產生場次");
        expect(zh).toContain("已有連續失敗紀錄");
      },
    );
  });

  test("job health distinguishes unknown codes and stale-only evidence", () => {
    const show = (runtimeHealth: object, work: () => void) =>
      kit.withQueries(
        {
          "volunteer-calendar": kit.ok({ activities: [] }),
          "volunteer-overview": kit.ok({
            date: "2026-10-25",
            counts: { pendingProfiles: 0, pendingRegistrations: 0, todayActivities: 0 },
            runtimeHealth,
          }),
        },
        work,
      );
    show(
      {
        state: "unknown",
        consecutiveFailures: 1,
        lastSuccessAt: null,
        lastFailureAt: "2026-10-25T02:15:00Z",
        diagnostic: { code: null, since: "2026-10-25T02:15:00Z" },
      },
      () => {
        const en = renderAdminInEnglish(<VolunteerOverview />);
        expectNoChineseText(en);
        expect(en).toContain("No readable error code is available");
        expect(en).toContain("Consecutive failures are recorded from at least");
        expect(en).not.toContain("Failed stage:");
        expect(renderAdminInChinese(<VolunteerOverview />)).toContain("未有可讀取的錯誤代碼");
      },
    );
    show(
      {
        state: "degraded",
        consecutiveFailures: 0,
        lastSuccessAt: "2026-10-25T00:15:00Z",
        lastFailureAt: null,
      },
      () => {
        const en = renderAdminInEnglish(<VolunteerOverview />);
        expectNoChineseText(en);
        expect(en).toContain("Two scheduled intervals have passed without a successful run");
        expect(en).not.toContain("Error code:");
        expect(en).not.toContain("consecutive runs failed");
        expect(renderAdminInChinese(<VolunteerOverview />)).toContain(
          "已超過兩個排程週期未有成功紀錄",
        );
      },
    );
    show(
      {
        state: "degraded",
        consecutiveFailures: 1,
        lastSuccessAt: "2026-10-25T00:15:00Z",
        lastFailureAt: "2026-10-25T02:15:00Z",
      },
      () => {
        const en = renderAdminInEnglish(<VolunteerOverview />);
        expectNoChineseText(en);
        expect(en).toContain("One recent run failed. Check that run record.");
        expect(en).not.toContain("Two scheduled intervals have passed");
        expect(en).not.toContain("consecutive runs failed");
        const zh = renderAdminInChinese(<VolunteerOverview />);
        expect(zh).toContain("最近有一次失敗紀錄，請檢查該次工作記錄。");
        expect(zh).not.toContain("已超過兩個排程週期未有成功紀錄");
      },
    );
    show(
      {
        state: "degraded",
        consecutiveFailures: 0,
        lastSuccessAt: "2026-10-25T02:15:00Z",
        lastFailureAt: null,
        expiredLease: true,
        diagnostic: { code: "VOLUNTEER_JOB_LEASE_LOST" },
      },
      () => {
        const en = renderAdminInEnglish(<VolunteerOverview />);
        expectNoChineseText(en);
        expect(en).toContain("still marked running after its lease ended");
        expect(en).toContain("Error code: VOLUNTEER_JOB_LEASE_LOST");
        expect(en).not.toContain("Two scheduled intervals have passed");
        expect(en).not.toContain("consecutive runs failed");
        expect(renderAdminInChinese(<VolunteerOverview />)).toContain(
          "仍標示為執行中，完成結果未被記錄",
        );
      },
    );
  });

  test("keeps the Chinese overview as it was", () => {
    kit.withQueries(full, () => {
      const markup = renderAdminInChinese(<VolunteerOverview />);
      for (const text of [
        "義工營運總覽",
        "待核實義工",
        "未來 14／30 日服務覆蓋",
        "已排妥已發布場次",
        "下一個已發布場次：",
        "2026年10月10日 (六) · " + FIXTURE.template + "：尚未建立場次",
        "今日服務安排",
        FIXTURE.role + " 尚欠 2 人",
        "6 人已確認 · 場次容量 12",
        "職務最低名額已達標",
        "2026年10月9日 (五) · 香港時間",
        "貓舍",
      ]) {
        expect(markup, text).toContain(text);
      }
    });
  });
});
