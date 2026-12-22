import { expect, test } from "bun:test";

import type { BacklogProgress } from "../../../lib/operations/backlogProgress";
import type { PersonalWorkOverview } from "../../../lib/operations/personalWork.server";
import type { TaskCard } from "../../../lib/operations/taskOverview.server";
import { expectNoChineseInCopy, renderAdminInChinese, renderAdminInEnglish } from "../i18n/testing";
import { personalWorkCopy } from "./personalWorkCopy";
import { PersonalWorkOverviewView } from "./PersonalWorkOverviewView";
import type { WorkDeferralController } from "./WorkDeferral";

const cards: TaskCard[] = [
  {
    key: "adoption_unassigned",
    label: "待分派領養個案",
    guidance: "按等候時間檢查未分派個案，先指派跟進人。",
    href: "/admin/applications?owner=unassigned&backlog=case",
    metric: { state: "ready", count: 5, oldestAt: "2026-12-01T00:00:00Z" },
  },
  {
    key: "followup_overdue",
    label: "逾期待跟進",
    guidance: "檢查到期任務，記錄下一步及跟進日期。",
    href: "/admin/coordinator/tasks?due=overdue&backlog=case",
    metric: { state: "ready", count: 4, oldestAt: "2026-12-01T00:00:00Z" },
  },
  {
    key: "content_drafts",
    label: "待審內容草稿",
    guidance: "核對資料來源及內容預覽，再安排送審。",
    href: "/admin/content?status=draft",
    metric: { state: "ready", count: 0, oldestAt: null },
  },
  {
    key: "animal_missing_photo",
    label: "待補相片動物",
    guidance: "補上已核實的動物相片及資料，再交內容審核。",
    href: "/admin?section=cat&missingPhoto=true&combined=true&backlog=photo",
    metric: { state: "ready", count: 3, oldestAt: "2026-12-03T00:00:00Z" },
  },
];

const personal: PersonalWorkOverview = {
  role: "staff",
  myCases: {
    state: "ready",
    count: 2,
    items: [
      {
        id: "case-1",
        applicantName: "Fixture applicant",
        animalType: "cat",
        createdAt: "2026-12-17T08:00:00Z",
        href: "/admin/applications/case-1?workflow=case",
      },
      {
        id: "case-2",
        applicantName: "Second applicant",
        animalType: "dog",
        createdAt: "2026-12-18T08:00:00Z",
        href: "/admin/applications/case-2?workflow=case",
      },
    ],
  },
  myFollowups: {
    state: "ready",
    count: 2,
    items: [
      {
        id: "task-1",
        caseId: "case-1",
        title: "Call applicant",
        dueAt: "2026-12-18T01:00:00Z",
        priority: "urgent",
        canDefer: false,
        href: "/admin/applications/case-1?workflow=case",
      },
      {
        id: "task-2",
        caseId: "case-2",
        title: "Send home check",
        dueAt: null,
        priority: "normal",
        canDefer: true,
        href: "/admin/applications/case-2?workflow=case",
      },
    ],
  },
  deferredFollowups: {
    state: "ready",
    count: 1,
    items: [
      {
        id: "task-3",
        caseId: "case-1",
        title: "Check medication",
        dueAt: "2026-12-22T01:00:00Z",
        priority: "low",
        href: "/admin/applications/case-1?workflow=case",
        deferredUntil: "2026-12-21T01:00:00Z",
      },
    ],
  },
  returnedFollowups: { state: "ready", count: 0, items: [] },
  urgentFollowups: {
    state: "ready",
    count: 1,
    items: [
      {
        id: "task-1",
        caseId: "case-1",
        title: "Call applicant",
        dueAt: "2026-12-18T01:00:00Z",
        priority: "urgent",
        href: "/admin/applications/case-1?workflow=case",
      },
    ],
  },
  waitingOnMe: {
    state: "ready",
    count: 2,
    items: [
      {
        kind: "adoption_assignment",
        id: "case-1",
        label: "Fixture applicant",
        at: "2026-12-17T08:00:00Z",
        amountCents: null,
        provider: null,
      },
      {
        kind: "followup_due",
        id: "task-1",
        label: "Call applicant",
        at: "2026-12-18T01:00:00Z",
        amountCents: null,
        provider: null,
      },
    ],
  },
  activityTrail: {
    state: "ready",
    count: 2,
    items: [
      {
        id: "audit-1",
        action: "adoption_case.assessment_save",
        entity: "adoption_case",
        entityId: "case-1",
        occurredAt: "2026-12-18T02:00:00Z",
        caseId: "case-1",
      },
      {
        id: "audit-2",
        action: "custom.event",
        entity: "unknown",
        entityId: "not-a-uuid",
        occurredAt: "2026-12-18T01:00:00Z",
        caseId: null,
      },
    ],
  },
  completedToday: {
    state: "ready",
    total: 3,
    categories: [
      { key: "adoption", count: 2 },
      { key: "finance", count: 1 },
    ],
  },
};

const progress: BacklogProgress = {
  key: "photo-missing",
  href: "/admin?section=cat&missingPhoto=true&combined=true&backlog=photo",
  updatedAt: "2026-12-18T09:00:00Z",
  skipped: ["animal-2"],
};

test("English personal dashboard copy has no Chinese text", () => {
  expectNoChineseInCopy(personalWorkCopy.en);
});

test("shows one prioritized work queue, compact my work, completed today and resume link", () => {
  const markup = renderAdminInEnglish(
    <PersonalWorkOverviewView role="staff" data={personal} cards={cards} progress={progress} />,
  );
  expect(markup).toContain("My work");
  expect(markup).toContain("2 cases · 2 follow-ups");
  expect(markup).toContain("Second applicant");
  expect(markup).toContain('href="/admin/applications/case-1?workflow=case"');
  expect((markup.match(/Call applicant/g) ?? []).length).toBe(1);
  expect(markup).toContain("Send home check");
  expect(markup).toContain("Continue case");
  expect(markup).toContain("Work on follow-up");
  expect(markup).toContain("Priority work");
  expect(markup).toContain("Do now");
  expect(markup).toContain("Today&#x27;s queues");
  expect(markup).toContain("3 queues with work · 1 clear");
  expect(markup).toContain("Start now");
  expect(markup).toContain("Other queues");
  expect(markup).toContain("Animals needing a photo");
  expect(markup).not.toContain("Payments to reconcile");
  expect(markup).toContain("Other queues you can clear one at a time");
  expect(markup).toContain("Start now · Adoption cases to assign");
  expect(markup).toContain("Start now · Overdue follow-ups");
  expect(markup).not.toContain("Content drafts to review");
  expect(markup).toContain("Assign a coordinator");
  expect(markup).toContain("Follow-up due soon or overdue");
  expect(markup).toContain("3 completed actions recorded today.");
  expect(markup).toContain("Adoption: 2");
  expect(markup).toContain("Finance and sponsorship: 1");
  expect(markup).toContain("Today&#x27;s activity");
  expect(markup).toContain("Recent activity (2)");
  expect(markup).toContain('id="recent-activity"');
  expect(markup).toContain("Deferred reminders (1)");
  expect(markup).toContain("Check medication");
  expect(markup).toContain("Saved assessment and updated stage");
  expect(markup).toContain("custom event");
  expect(markup).toContain("Continue reviewing");
  expect(markup).toContain(
    'href="/admin?section=cat&amp;missingPhoto=true&amp;combined=true&amp;backlog=photo"',
  );
});

test("treasurer sees role queues without adoption personal work or resume link", () => {
  const markup = renderAdminInEnglish(
    <PersonalWorkOverviewView
      role="treasurer"
      data={{
        ...personal,
        role: "treasurer",
        waitingOnMe: {
          state: "ready",
          count: 1,
          items: [
            {
              kind: "payment_pending",
              id: "payment-1",
              label: "manual",
              at: "2026-12-17T08:00:00Z",
              amountCents: 125000,
              provider: "manual",
            },
          ],
        },
      }}
      cards={[
        {
          key: "payment_pending",
          label: "待對帳款項",
          guidance: "核對付款證據及對帳資料，再逐筆確認款項。",
          href: "/admin?section=payments#manual-confirmations",
          metric: { state: "ready", count: 2, oldestAt: null },
        },
        {
          key: "sponsorship_followup",
          label: "助養待跟進",
          guidance: "核對付款及待跟進承諾。",
          href: "/admin/sponsorships?status=needs_followup",
          metric: { state: "ready", count: 2, oldestAt: null },
        },
      ]}
      progress={progress}
    />,
  );
  expect(markup).not.toContain("My work");
  expect(markup).not.toContain("My adoption cases");
  expect(markup).toContain("Priority work");
  expect(markup).toContain("Do now");
  expect(markup).toContain("Sponsorships needing follow-up");
  expect(markup).toContain("Today&#x27;s activity");
  expect(markup).toContain("Confirm a pending payment");
  expect(markup).toContain("Manual · HK$1,250.00");
  expect(markup).not.toContain("Other queues you can clear one at a time");
  expect(markup).not.toContain("Payments to reconcile");
  expect(markup).not.toContain("Continue reviewing");
});

test("unavailable personal sources do not show a real zero", () => {
  const markup = renderAdminInEnglish(
    <PersonalWorkOverviewView
      role="admin"
      data={{
        ...personal,
        role: "admin",
        myCases: { state: "unavailable" },
        urgentFollowups: { state: "unavailable" },
        completedToday: { state: "unavailable" },
      }}
      cards={[
        {
          ...cards[1]!,
          metric: { state: "unavailable" },
        },
      ]}
      progress={null}
    />,
  );
  expect(markup).toContain("Could not be read");
  expect(markup).toContain("Could not read today&#x27;s completed actions.");
  expect(markup).toContain("Some work sources could not be read, so this list may be incomplete.");
  expect(markup).not.toContain("Nothing waiting right now.");
});

test("Today keeps unknown queues in the denominator and offers one retry", () => {
  const markup = renderAdminInEnglish(
    <PersonalWorkOverviewView
      role="staff"
      data={{
        ...personal,
        urgentFollowups: { state: "ready", count: 0, items: [] },
        waitingOnMe: { state: "ready", count: 0, items: [] },
      }}
      cards={[cards[2]!, { ...cards[1]!, metric: { state: "unavailable" } }]}
      progress={null}
      onRetry={() => {}}
    />,
  );
  expect(markup).toMatch(/<progress[^>]*value="1"[^>]*max="2"/);
  expect(markup).not.toContain("Nothing is ready to start right now.");
  expect(markup.match(/Retry loading Today/g)).toHaveLength(1);
  expect(markup).toContain("Fixture applicant");
});

test("a personal reminder outage can be retried even when the queue totals are available", () => {
  const markup = renderAdminInEnglish(
    <PersonalWorkOverviewView
      role="staff"
      data={{ ...personal, deferredFollowups: { state: "unavailable" } }}
      cards={cards}
      progress={null}
      onRetry={() => {}}
      retrying
    />,
  );
  expect(markup).toContain("Could not read deferred reminders");
  expect(markup).toContain("Reloading Today");
  expect(markup).toContain("disabled");
  expect(markup).toContain("Fixture applicant");
});

test("renders Traditional Chinese labels", () => {
  const markup = renderAdminInChinese(
    <PersonalWorkOverviewView role="staff" data={personal} cards={cards} progress={progress} />,
  );
  expect(markup).toContain("我的工作");
  expect(markup).toContain("優先工作");
  expect(markup).toContain("立即處理");
  expect(markup).toContain("今日活動");
  expect(markup).toContain("繼續審閱");
});

const deferralController = (
  overrides: Partial<WorkDeferralController> = {},
): WorkDeferralController => ({
  dialogItem: null,
  completion: null,
  announcedReturns: [],
  submitting: false,
  completionError: null,
  openDialog: () => {},
  closeDialog: () => {},
  submitDefer: async () => {},
  restore: async () => true,
  dismissCompletion: () => {},
  dismissReturn: async () => true,
  ...overrides,
});

test("offers Defer only on eligible rows in My work", () => {
  const markup = renderAdminInEnglish(
    <PersonalWorkOverviewView
      role="staff"
      data={{
        ...personal,
        myFollowups: {
          state: "ready",
          count: 3,
          items: [
            ...(personal.myFollowups.state === "ready" ? personal.myFollowups.items : []),
            {
              id: "task-high",
              caseId: "case-1",
              title: "High priority task",
              dueAt: null,
              priority: "high",
              canDefer: false,
              href: "/admin/applications/case-1?workflow=case",
            },
          ],
        },
      }}
      cards={cards}
      progress={progress}
      deferrals={deferralController()}
    />,
  );
  expect(markup).toContain('aria-label="Defer reminder: Send home check"');
  expect(markup).not.toContain('aria-label="Defer reminder: Call applicant"');
  expect(markup).not.toContain('aria-label="Defer reminder: High priority task"');
});

test("shows deferral completion and auto-return notices with the reason", () => {
  const deferred = renderAdminInEnglish(
    <PersonalWorkOverviewView
      role="staff"
      data={personal}
      cards={cards}
      progress={progress}
      deferrals={deferralController({
        completion: {
          kind: "deferred",
          itemId: "task-2",
          title: "Send home check",
          deferredUntil: "2026-12-24T01:00:00Z",
        },
      })}
    />,
  );
  expect(deferred).toContain("Reminder deferred until 24 Dec 2026 (Thu) 09:00");
  expect(deferred).toContain("Restore now");
  expect(deferred).toContain("Back to Today");

  const returned = renderAdminInEnglish(
    <PersonalWorkOverviewView
      role="staff"
      data={personal}
      cards={cards}
      progress={progress}
      deferrals={deferralController({
        announcedReturns: [
          {
            id: "task-returned",
            caseId: null,
            title: null,
            dueAt: null,
            priority: null,
            deferredUntil: "2026-12-21T01:00:00Z",
            returnedAt: "2026-12-18T01:00:00Z",
            returnReason: "reassigned",
          },
        ],
      })}
    />,
  );
  expect(returned).toContain("A deferred reminder returned: the follow-up was reassigned");
});

test("treasurer sees the payment focus link and manual-payment resume link", () => {
  const markup = renderAdminInEnglish(
    <PersonalWorkOverviewView
      role="treasurer"
      data={{
        ...personal,
        role: "treasurer",
        urgentFollowups: { state: "ready", count: 0, items: [] },
        waitingOnMe: { state: "ready", count: 0, items: [] },
      }}
      cards={[
        {
          key: "payment_pending",
          label: "待對帳款項",
          guidance: "核對付款證據及對帳資料，再逐筆確認款項。",
          href: "/admin?section=payments#manual-confirmations",
          metric: { state: "ready", count: 2, oldestAt: null },
        },
      ]}
      progress={{
        key: "payment-manual",
        href: "/admin/payments?backlog=payment",
        updatedAt: "2026-12-19T02:00:00Z",
        skipped: [],
      }}
    />,
  );
  expect(markup).toContain("Payments to reconcile");
  expect(markup).toContain('href="/admin/payments?backlog=payment"');
  expect(markup).toContain("Start now");
  expect(markup).toContain("Continue manual payment confirmations");
});

test("shows bounded queue previews with direct links only for supported records", () => {
  const markup = renderAdminInEnglish(
    <PersonalWorkOverviewView
      role="admin"
      data={{
        ...personal,
        role: "admin",
        urgentFollowups: { state: "ready", count: 0, items: [] },
        waitingOnMe: { state: "ready", count: 0, items: [] },
      }}
      cards={[
        {
          key: "content_drafts",
          label: "待審內容草稿",
          guidance: "Check drafts.",
          href: "/admin/content?status=draft",
          metric: { state: "ready", count: 4, oldestAt: "2026-12-17T08:00:00Z" },
          previews: [
            {
              id: "00000000-0000-4000-8000-000000000011",
              title: "Draft story",
              subtitle: "draft",
              at: "2026-12-17T08:00:00Z",
              caseId: null,
              amountCents: null,
              provider: null,
              kind: null,
            },
          ],
        },
        {
          key: "payment_pending",
          label: "待對帳款項",
          guidance: "Check payments.",
          href: "/admin?section=payments#manual-confirmations",
          metric: { state: "ready", count: 2, oldestAt: null },
          previews: [
            {
              id: "00000000-0000-4000-8000-000000000012",
              title: "Fixture donor",
              subtitle: "fps",
              at: "2026-12-17T08:00:00Z",
              caseId: null,
              amountCents: 125000,
              provider: "fps",
              kind: null,
            },
          ],
        },
      ]}
      progress={null}
    />,
  );
  expect(markup).toContain("Content drafts to review item previews");
  expect(markup).toContain("Draft story");
  expect(markup).toContain(
    'href="/admin/content/00000000-0000-4000-8000-000000000011?status=draft&amp;backlog=draft"',
  );
  expect(markup).toContain("Fixture donor");
  expect(markup).toContain("HK$1,250.00 · FPS");
  expect(markup).toContain("Payments to reconcile item previews");
});

test("shows a next-step action and keeps at most two previews per queue", () => {
  const preview = (id: string, title: string) => ({
    id,
    title,
    subtitle: "draft",
    at: "2026-12-17T08:00:00Z",
    caseId: null,
    amountCents: null,
    provider: null,
    kind: null,
  });
  const markup = renderAdminInEnglish(
    <PersonalWorkOverviewView
      role="admin"
      data={{
        ...personal,
        role: "admin",
        urgentFollowups: { state: "ready", count: 0, items: [] },
        waitingOnMe: { state: "ready", count: 0, items: [] },
      }}
      cards={[
        {
          key: "content_drafts",
          label: "待審內容草稿",
          guidance: "Check drafts.",
          href: "/admin/content?status=draft",
          metric: { state: "ready", count: 4, oldestAt: "2026-12-17T08:00:00Z" },
          previews: [
            preview("00000000-0000-4000-8000-000000000011", "Draft one"),
            preview("00000000-0000-4000-8000-000000000012", "Draft two"),
            preview("00000000-0000-4000-8000-000000000013", "Draft three"),
          ],
        },
      ]}
      progress={null}
    />,
  );
  expect(markup).toContain("Next step");
  expect(markup).toContain("Start this item");
  expect(markup).toContain("Draft one");
  expect(markup).toContain("Draft two");
  expect(markup).not.toContain("Draft three");
});
