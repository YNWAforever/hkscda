import { describe, expect, test } from "bun:test";

import type { TeamCoverage } from "../../../lib/operations/teamCoverage.server";
import {
  expectNoChineseInCopy,
  expectNoChineseText,
  renderAdminInChinese,
  renderAdminInEnglish,
} from "../i18n/testing";
import { TeamCoverageView } from "./TeamCoverage";
import { teamCoverageCopy } from "./teamCoverageCopy";

const ownerOne = "11111111-1111-4111-8111-111111111111";
const ownerTwo = "22222222-2222-4222-8222-222222222222";
const ownerThree = "33333333-3333-4333-8333-333333333333";

const adminCoverage: TeamCoverage = {
  generatedAt: "2026-12-21T02:00:00.000Z",
  domains: [
    {
      domain: "adoption",
      handoffAllowed: true,
      totalOpenCount: 5,
      unassignedCount: 2,
      overdueCount: 1,
      inactiveAssignedCount: 1,
      oldestOpenAt: "2026-12-01T00:00:00.000Z",
      oldestUnassignedAt: "2026-12-02T00:00:00.000Z",
      oldestOverdueDueAt: "2026-12-05T00:00:00.000Z",
      oldestInactiveAt: "2026-12-03T00:00:00.000Z",
      owners: [
        {
          ownerId: ownerOne,
          email: "former.staff@example.test",
          role: "staff",
          accountState: "disabled",
          count: 1,
          overdueCount: 1,
          oldestAt: "2026-12-03T00:00:00.000Z",
        },
        {
          ownerId: ownerTwo,
          email: "active.staff@example.test",
          role: "staff",
          accountState: "active",
          count: 2,
          overdueCount: 0,
          oldestAt: "2026-12-04T00:00:00.000Z",
        },
      ],
    },
    {
      domain: "supporter",
      handoffAllowed: true,
      totalCount: 120,
      unassignedCount: 30,
      inactiveAssignedCount: 0,
      oldestUnassignedAt: "2025-01-01T00:00:00.000Z",
      oldestInactiveAt: null,
      owners: [
        {
          ownerId: ownerThree,
          email: "finance@example.test",
          role: "treasurer",
          accountState: "active",
          count: 9,
          overdueCount: null,
          oldestAt: null,
        },
      ],
    },
    {
      domain: "sponsorship",
      handoffAllowed: true,
      totalOpenCount: 4,
      unassignedCount: 1,
      inactiveAssignedCount: 0,
      oldestOpenAt: "2026-12-10T00:00:00.000Z",
      oldestUnassignedAt: null,
      oldestInactiveAt: null,
      owners: [],
    },
  ],
};

describe("team coverage view", () => {
  test("shows counts-only coverage, exact filtered links and handoff entries in Chinese", () => {
    const markup = renderAdminInChinese(
      <TeamCoverageView coverage={adminCoverage} onHandoff={() => {}} />,
    );
    expect(markup).toContain("團隊覆蓋");
    expect(markup).toContain("領養個案");
    expect(markup).toContain("支持者");
    expect(markup).toContain("助養跟進");
    expect(markup).toContain("開啟中：5");
    expect(markup).toContain("未分派：2");
    expect(markup).toContain("有逾期跟進：1");
    expect(markup).toContain("需要重新分派：1");
    expect(markup).toContain("需要重新分派");
    expect(markup).toContain('href="/admin/applications?owner=unassigned"');
    expect(markup).toContain('href="/admin/applications?overdue=true"');
    expect(markup).toContain(`href="/admin/applications?owner=user&amp;ownerUser=${ownerOne}"`);
    expect(markup).toContain(
      `href="/admin/applications?owner=user&amp;ownerUser=${ownerOne}&amp;overdue=true"`,
    );
    expect(markup).toContain('href="/admin/supporters?owner=unassigned"');
    expect(markup).toContain(`href="/admin/supporters?owner=user&amp;ownerUser=${ownerThree}"`);
    expect(markup).toContain(
      'href="/admin/sponsorships?status=needs_followup&amp;owner=unassigned"',
    );
    expect(markup).toContain('aria-label="移交 former.staff@example.test"');
    expect(markup).toContain("分派未分派個案");
    expect(markup).toContain("重新分派停用帳戶的 1 個個案");
    expect(markup).toContain("指派未指派支持者");
    expect(markup).toContain("支持者沒有跟進期限");
    expect(markup).not.toContain("applicant");
    expect(markup).not.toContain("provider");
  });

  test("renders English copy without Chinese text and keeps the copy module parity", () => {
    expectNoChineseInCopy(teamCoverageCopy.en);
    const markup = renderAdminInEnglish(
      <TeamCoverageView
        coverage={{
          ...adminCoverage,
          domains: adminCoverage.domains.map((domain) => ({ ...domain, owners: [] })),
        }}
        onHandoff={() => {}}
      />,
    );
    expectNoChineseText(markup);
    expect(markup).toContain("Team coverage");
    expect(markup).toContain("Adoption cases");
    expect(markup).toContain("Supporters");
    expect(markup).toContain("Sponsorship follow-ups");
    expect(markup).toContain("Unassigned: 2");
    expect(markup).toContain("With overdue follow-up: 1");
    expect(markup).toContain("Assign unassigned cases");
  });

  test("hides handoff and explains who can act when the role cannot reassign", () => {
    const readOnly: TeamCoverage = {
      ...adminCoverage,
      domains: [
        { ...adminCoverage.domains[0]!, handoffAllowed: false },
        { ...adminCoverage.domains[2]!, handoffAllowed: false },
      ],
    };
    const markup = renderAdminInChinese(
      <TeamCoverageView coverage={readOnly} onHandoff={() => {}} />,
    );
    expect(markup).not.toContain("移交 ");
    expect(markup).not.toContain("分派未分派個案");
    expect(markup).not.toContain("重新分派停用帳戶");
    expect(markup).toContain("個案分派及移交由管理員處理");
    expect(markup).toContain("跟進負責人由職員或管理員移交");
  });
});
