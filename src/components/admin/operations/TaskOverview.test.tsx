import { expect, mock, test } from "bun:test";
import type { TaskCard } from "../../../lib/operations/taskOverview.server";
import type { ReactNode } from "react";

const realRouter = await import("@tanstack/react-router");
mock.module("@tanstack/react-router", () => ({
  ...realRouter,
  Link: ({ children, to, className }: { children?: ReactNode; to: string; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));

const { TaskOverviewView } = await import("./TaskOverview");
import { hasNoOpenTasks, orderTaskCards } from "./taskOverviewState";
import { renderAdminInChinese } from "../i18n/testing";

test("task overview distinguishes real zero from unavailable", () => {
  const html = renderAdminInChinese(
    <TaskOverviewView
      cards={[
        {
          key: "payment_pending",
          label: "待對帳款項",
          guidance: "核對付款證據及對帳資料，再逐筆確認款項。",
          href: "/admin?section=payments",
          metric: { state: "ready", count: 0, oldestAt: null },
        },
        {
          key: "delivery_attention",
          label: "收條／通知需處理",
          guidance: "核對已收款及收件資料，再逐筆處理失敗工作。",
          href: "/admin?section=payments",
          metric: { state: "unavailable" },
        },
      ]}
    />,
  );
  expect(html).toContain("0");
  expect(html).toContain("未能讀取");
  expect(html).toContain("/admin?section=payments");
});

test("task overview presents the role tasks as independent queues with direct destinations", () => {
  const html = renderAdminInChinese(
    <TaskOverviewView
      cards={[
        {
          key: "payment_pending",
          label: "待對帳款項",
          guidance: "核對付款證據及對帳資料，再逐筆確認款項。",
          href: "/admin?section=payments",
          metric: { state: "ready", count: 2, oldestAt: null },
        },
      ]}
    />,
  );
  expect(html).toContain("<ul");
  expect(html).not.toContain("<ol");
  expect(html).not.toContain("步驟");
  expect(html).toContain("各項待辦");
  expect(html).toContain("核對付款證據及對帳資料");
  expect(html).toContain('href="/admin?section=payments"');
});

const queue = (key: TaskCard["key"], metric: TaskCard["metric"]): TaskCard => ({
  key,
  label: key,
  guidance: key,
  href: "/admin/tasks",
  metric,
});

test("task overview shows one empty state when every queue is 0", () => {
  const cards = [
    queue("payment_pending", { state: "ready", count: 0, oldestAt: null }),
    queue("delivery_attention", { state: "ready", count: 0, oldestAt: null }),
  ];
  expect(hasNoOpenTasks(cards)).toBe(true);
  const html = renderAdminInChinese(<TaskOverviewView cards={cards} />);
  expect(html).toContain("目前沒有待辦");
  expect(html).not.toContain("<li");
  expect(html).not.toContain("開啟工作區");
});

test("task overview keeps the cards when any queue has work or could not be read", () => {
  const zero = queue("payment_pending", { state: "ready", count: 0, oldestAt: null });
  const busy = [zero, queue("delivery_attention", { state: "ready", count: 3, oldestAt: null })];
  const unknown = [zero, queue("delivery_attention", { state: "unavailable" })];
  for (const cards of [busy, unknown]) {
    expect(hasNoOpenTasks(cards)).toBe(false);
    const html = renderAdminInChinese(<TaskOverviewView cards={cards} />);
    expect(html).not.toContain("目前沒有待辦");
    expect((html.match(/<li/g) ?? []).length).toBe(2);
  }
});

test("task overview does not call an answer with no queues 'nothing to do'", () => {
  // No cards means nothing was read (every role has queues), not that every queue is empty.
  expect(hasNoOpenTasks([])).toBe(false);
  expect(renderAdminInChinese(<TaskOverviewView cards={[]} />)).not.toContain("目前沒有待辦");
});

test("orders actionable queues first, unreadable queues next and empty queues last", () => {
  const cards = [
    queue("payment_pending", { state: "ready", count: 0, oldestAt: null }),
    queue("delivery_attention", { state: "unavailable" }),
    queue("content_drafts", { state: "ready", count: 4, oldestAt: "2026-10-01T00:00:00Z" }),
    queue("media_failed", { state: "ready", count: 2, oldestAt: "2026-10-02T00:00:00Z" }),
  ];
  expect(orderTaskCards(cards).map((card) => card.key)).toEqual([
    "content_drafts",
    "media_failed",
    "delivery_attention",
    "payment_pending",
  ]);
});
