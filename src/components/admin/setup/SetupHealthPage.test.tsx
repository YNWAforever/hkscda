import { describe, expect, test } from "bun:test";

import type { SetupHealthCheck } from "../../../lib/admin/setupHealth";
import {
  expectNoChineseInCopy,
  expectNoChineseText,
  renderAdminInChinese,
  renderAdminInEnglish,
} from "../i18n/testing";
import { SetupHealthContent } from "./SetupHealthPage";
import { setupHealthCopy } from "./setupHealthCopy";

const checks: SetupHealthCheck[] = [
  {
    id: "animal_missing_photo",
    section: "daily",
    state: "ok",
    href: "/admin?section=cat&missingPhoto=true",
    value: 0,
  },
  {
    id: "followup_overdue",
    section: "adoptions",
    state: "attention",
    href: "/admin/coordinator/tasks?due=overdue",
    value: 2,
  },
  {
    id: "payment_pending",
    section: "payments",
    state: "ok",
    href: "/admin?section=payments#manual-confirmations",
    value: 0,
  },
  {
    id: "payment_methods",
    section: "payments",
    state: "ok",
    href: "/admin/payment-methods",
  },
  {
    id: "content_expired",
    section: "content",
    state: "unavailable",
    href: "/admin/content?quality=expired",
  },
  {
    id: "volunteer_generation",
    section: "volunteers",
    state: "info",
    href: "/admin/volunteers/settings",
    value: 0,
  },
  {
    id: "volunteer_job",
    section: "volunteers",
    state: "attention",
    href: "/admin/volunteers",
  },
];

describe("Setup Health page", () => {
  test("English copy has no Chinese", () => {
    expectNoChineseInCopy(setupHealthCopy.en);
  });

  test("renders check states, counts, direct links and read-only generation in English", () => {
    const markup = renderAdminInEnglish(
      <SetupHealthContent checks={checks} role="admin" checkedAt="2026-12-19T12:00:00Z" />,
    );
    expectNoChineseText(markup);
    for (const text of [
      "Check summary",
      "Needs attention",
      "Could not check",
      "Daily operations",
      "Adoption work",
      "Payments and sponsorship",
      "Public content",
      "Volunteers and scheduling",
      "Overdue follow-ups",
      "Expired content",
      "Public payment methods",
      "Automatic volunteer shift generation",
      "Off",
      'href="/admin/coordinator/tasks?due=overdue"',
      'href="/admin/content?quality=expired"',
      'href="/admin/payment-methods"',
      "All settings",
      "Search settings",
      "Suggested owner:",
      "3 healthy checks",
      "Team and access",
      "Access management",
      "Status settings",
      "Volunteer policy settings",
    ]) {
      expect(markup, text).toContain(text);
    }
    expect(markup).toContain("This page cannot turn on generation or publish shifts.");
    expect(markup.indexOf('id="setup-attention-heading"')).toBeLessThan(
      markup.indexOf('aria-label="Check summary"'),
    );
  });

  test("renders Chinese labels and a positive generation value as read-only", () => {
    const markup = renderAdminInChinese(
      <SetupHealthContent
        checks={[
          ...checks.filter((check) => check.id !== "volunteer_generation"),
          {
            id: "volunteer_generation",
            section: "volunteers",
            state: "info",
            href: "/admin/volunteers/settings",
            value: 3,
          },
        ]}
        role="admin"
        checkedAt={null}
      />,
    );
    for (const text of [
      "需要注意",
      "無法檢查",
      "日常營運",
      "領養工作",
      "收款與助養",
      "公開內容",
      "義工與排班",
      "所有設定",
      "搜尋設定",
      "建議負責",
      "已設定 3 日（唯讀）",
      "義工政策設定",
    ]) {
      expect(markup, text).toContain(text);
    }
  });

  test("shows an all-clear message when nothing needs attention", () => {
    const markup = renderAdminInEnglish(
      <SetupHealthContent checks={[]} role="staff" checkedAt={null} />,
    );
    expectNoChineseText(markup);
    expect(markup).toContain("Nothing needs attention right now");
    expect(markup).toContain("All settings");
  });

  test("shows repair steps and a Recheck control on attention cards", () => {
    const markup = renderAdminInEnglish(
      <SetupHealthContent
        checks={checks}
        role="admin"
        checkedAt={null}
        onRecheck={() => undefined}
      />,
    );
    expect(markup).toContain("Repair steps");
    expect(markup).toContain("Recheck");
    expect(markup).toContain("After contacting the applicant, mark it complete");
    expect(markup).toContain("Open the expired content queue.");
  });

  test("the volunteer policy guide keeps generation off and the pilot unpublished", () => {
    const markup = renderAdminInEnglish(
      <SetupHealthContent
        checks={[
          {
            id: "volunteer_policy",
            section: "volunteers",
            state: "attention",
            href: "/admin/volunteers/settings",
          },
        ]}
        role="admin"
        checkedAt={null}
      />,
    );
    expect(markup).toContain("Setup only reads status and never turns on automatic generation.");
    expect(markup).toContain("Keep generation off");
    expect(markup).toContain("publishing individual shifts as a separate decision");
  });

  test("staff and treasurer guides describe only the actions their roles can take", () => {
    const staff = renderAdminInEnglish(
      <SetupHealthContent
        checks={[
          {
            id: "adoption_unassigned",
            section: "adoptions",
            state: "attention",
            href: "/admin/applications?owner=unassigned&backlog=case",
            value: 2,
          },
          {
            id: "payment_methods",
            section: "payments",
            state: "attention",
            href: "/admin/payment-methods",
          },
          {
            id: "volunteer_job",
            section: "volunteers",
            state: "attention",
            href: "/admin/volunteers",
          },
        ]}
        role="staff"
        checkedAt={null}
      />,
    );
    expect(staff).toContain("Ask an administrator to assign or reassign an owner");
    expect(staff).not.toContain("Use Assign case on the latest case");
    expect(staff).toContain("You can prepare or submit draft changes");
    expect(staff).toContain(
      "publishing or returning a submitted method needs a treasurer or administrator",
    );
    expect(staff).toContain("Ask an administrator to fix the cause and retry");
    expect(staff).toContain("Admin (staff can report)");

    const treasurer = renderAdminInEnglish(
      <SetupHealthContent
        checks={[
          {
            id: "sponsorship_proof_pending",
            section: "payments",
            state: "attention",
            href: "/admin/sponsorships?proof=pending",
            value: 1,
          },
          {
            id: "sponsorship_followup",
            section: "payments",
            state: "attention",
            href: "/admin/sponsorships?status=needs_followup",
            value: 1,
          },
        ]}
        role="treasurer"
        checkedAt={null}
      />,
    );
    expect(treasurer).toContain(
      "ask an administrator or staff member to approve or reject the proof",
    );
    expect(treasurer).toContain("Ask an administrator or staff member to assign a follow-up owner");
    expect(treasurer).toContain("Suggested owner:");
  });

  test("shows only settings destinations the current role can open", () => {
    const staff = renderAdminInEnglish(
      <SetupHealthContent checks={[]} role="staff" checkedAt={null} />,
    );
    expectNoChineseText(staff);
    expect(staff).toContain('href="/admin/payment-methods"');
    expect(staff).toContain('href="/admin/faq"');
    expect(staff).toContain('href="/admin/content/about"');
    expect(staff).toContain('href="/admin/content/adoption"');
    expect(staff).toContain('href="/admin/content/knowledge"');
    expect(staff).toContain('href="/admin/site/partner-logos"');
    expect(staff).not.toContain('href="/admin/access"');
    expect(staff).not.toContain('href="/admin/volunteers/settings"');
    expect(staff).not.toContain('href="/admin/coordinator/statuses"');
    expect(staff).not.toContain('href="/admin/governance"');

    const treasurer = renderAdminInEnglish(
      <SetupHealthContent checks={[]} role="treasurer" checkedAt={null} />,
    );
    expect(treasurer).toContain('href="/admin/payment-methods"');
    expect(treasurer).not.toContain('href="/admin/faq"');
    expect(treasurer).not.toContain('href="/admin/access"');

    const admin = renderAdminInEnglish(
      <SetupHealthContent checks={[]} role="admin" checkedAt={null} />,
    );
    for (const href of [
      "/admin/access",
      "/admin/coordinator/statuses",
      "/admin/volunteers/settings",
      "/admin/volunteers/daily-settings",
      "/admin/volunteers/assessments",
      "/admin/volunteers/sources",
      "/admin/volunteers/simulation",
      "/admin/governance",
    ]) {
      expect(admin, href).toContain(`href="${href}"`);
    }
  });
});
