import { describe, expect, mock, test } from "bun:test";
import type { ReactNode } from "react";

import {
  selectTaskDefinitions,
  type TaskCard,
  type TaskKey,
} from "../../../lib/operations/taskOverview.server";
import {
  expectNoChineseInCopy,
  expectNoChineseText,
  renderAdminInChinese,
  renderAdminInEnglish,
} from "../i18n/testing";

const realQuery = await import("@tanstack/react-query");
const realRouter = await import("@tanstack/react-router");

mock.module("@tanstack/react-router", () => ({
  ...realRouter,
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

type QueryState = Record<string, unknown>;
let identity: QueryState = {};
let tasks: QueryState = {};

mock.module("@tanstack/react-query", () => ({
  ...realQuery,
  useQueryClient: () => ({ invalidateQueries: async () => {} }),
  useMutation: () => ({
    mutate() {},
    mutateAsync: async () => {},
    reset() {},
    isPending: false,
    isError: false,
    isSuccess: false,
    error: null,
    data: undefined,
  }),
  useQuery: (options: { queryKey: readonly unknown[] }) =>
    options.queryKey[0] === "admin-me" ? identity : tasks,
}));

const { TaskOverview, TaskOverviewPage, TaskOverviewView } = await import("./TaskOverview");
const { operationsCopy } = await import("./copy");

const ACTIVE = { data: { admin: { authUserId: "a", role: "admin", status: "active" } } };
const OLDEST = "2026-10-01T02:30:00Z";

function cardsFor(role: "staff" | "treasurer" | "admin"): TaskCard[] {
  return selectTaskDefinitions(role).map((card, index) => ({
    ...card,
    metric:
      index % 2 === 0
        ? { state: "ready", count: index + 1, oldestAt: OLDEST }
        : { state: "unavailable" },
  }));
}

describe("task overview in English", () => {
  test("shows every role's cards in English, whatever text the server sent", () => {
    for (const role of ["staff", "treasurer", "admin"] as const) {
      const markup = renderAdminInEnglish(<TaskOverviewView cards={cardsFor(role)} />);
      expectNoChineseText(markup);
      expect(markup).toContain("Open tasks");
      // The queues are independent: no "Step n" numbering and no ordered list.
      expect(markup).not.toMatch(/Step \d/);
      expect(markup).not.toContain("<ol");
      expect(markup).toContain("Open workspace");
      expect(markup).toContain("Could not be read");
      expect(markup).toContain("Oldest: 1 Oct 2026 (Thu) 10:30");
    }
  });

  test("names the cards by key", () => {
    const markup = renderAdminInEnglish(<TaskOverviewView cards={cardsFor("admin")} />);
    expect(markup).toContain("Content drafts to review");
    expect(markup).toContain("Expired content");
    expect(markup).toContain("Public media repairs that failed");
    expect(markup).toContain("Check the expired content");
  });

  test("shows a card with a key it does not know using the server's own text", () => {
    // A deploy can add a card before this page has loaded the code that knows it.
    const skewed: TaskCard = {
      key: "brand_new_task" as unknown as TaskKey,
      label: "新工作",
      guidance: "新的指引。",
      href: "/admin/new",
      metric: { state: "ready", count: 4, oldestAt: null },
    };
    const english = renderAdminInEnglish(
      <TaskOverviewView cards={[skewed, ...cardsFor("treasurer")]} />,
    );
    expect(english).toContain("新工作");
    expect(english).toContain("新的指引。");
    expect(english).toContain('href="/admin/new"');
    // The cards it does know are still in English.
    expectNoChineseText(english, { allow: ["新工作", "新的指引。"] });
    expect(english).toContain("Payments to reconcile");
  });

  test("shows the page heading and introduction in English", () => {
    identity = ACTIVE;
    tasks = { isLoading: true };
    const markup = renderAdminInEnglish(<TaskOverviewPage />);
    expectNoChineseText(markup);
    expect(markup).toMatch(/<h1[^>]*>Task overview<\/h1>/);
    expect(markup).toContain("Shows the workload for your current access.");
  });

  test("links Today to the Action Center", () => {
    identity = ACTIVE;
    tasks = { data: { cards: cardsFor("staff") } };
    const markup = renderAdminInEnglish(<TaskOverview />);
    expectNoChineseText(markup);
    expect(markup).toContain("Action Center");
    expect(markup).toContain('href="/admin/operations"');
  });

  test("shows each loading and failure state in English", () => {
    identity = { isPending: true };
    const checking = renderAdminInEnglish(<TaskOverview />);
    expectNoChineseText(checking);
    expect(checking).toContain("Checking your staff account…");

    identity = { data: { admin: { authUserId: "a", role: "admin", status: "disabled" } } };
    const unconfirmed = renderAdminInEnglish(<TaskOverview />);
    expectNoChineseText(unconfirmed);
    expect(unconfirmed).toContain("Could not confirm an active staff account. Sign in again.");

    identity = ACTIVE;
    tasks = { isLoading: true };
    const loading = renderAdminInEnglish(<TaskOverview />);
    expectNoChineseText(loading);
    expect(loading).toContain("Loading tasks…");

    tasks = { isError: true, error: new Error("boom"), isFetching: false };
    const failed = renderAdminInEnglish(<TaskOverview />);
    expectNoChineseText(failed);
    expect(failed).toContain("Could not load");
    expect(failed).toContain("Retry");

    tasks = { data: { cards: cardsFor("staff") } };
    expectNoChineseText(renderAdminInEnglish(<TaskOverview />));

    // A failed background refetch of an identity already on hand keeps the cards.
    identity = { ...ACTIVE, isError: true, error: new Error("offline") };
    const kept = renderAdminInEnglish(<TaskOverview />);
    expect(kept).not.toContain("Could not confirm an active staff account");
    expect(kept).toContain("<ul");

    // With no identity at all, the page still says it could not confirm one.
    identity = { isError: true, error: new Error("offline") };
    expect(renderAdminInEnglish(<TaskOverview />)).toContain(
      "Could not confirm an active staff account. Sign in again.",
    );
  });

  test("shows one empty state instead of the cards when every queue is 0", () => {
    const empty = cardsFor("admin").map((card) => ({
      ...card,
      metric: { state: "ready" as const, count: 0, oldestAt: null },
    }));
    const markup = renderAdminInEnglish(<TaskOverviewView cards={empty} />);
    expectNoChineseText(markup);
    expect(markup).toContain("Nothing to do right now");
    expect(markup).not.toContain("<li");
    expect(markup).not.toContain("Open workspace");
  });

  test("has no Chinese anywhere in the English copy", () => {
    expectNoChineseInCopy(operationsCopy.en);
  });
});

describe("task overview in Chinese", () => {
  test("is unchanged", () => {
    identity = ACTIVE;
    tasks = { isLoading: true };
    const page = renderAdminInChinese(<TaskOverviewPage />);
    expect(page).toMatch(/<h1[^>]*>待辦總覽<\/h1>/);
    expect(page).toContain(
      "按你目前的職員權限顯示工作量。未能讀取的來源會顯示未知，請到工作區核對及處理。",
    );
    expect(page).toContain("正在載入待辦…");

    identity = { isPending: true };
    expect(renderAdminInChinese(<TaskOverview />)).toContain("正在核對職員身份…");
    identity = { data: { admin: { authUserId: "a", role: "admin", status: "disabled" } } };
    expect(renderAdminInChinese(<TaskOverview />)).toContain("未能確認有效職員身份，請重新登入。");
  });

  test("shows a card with a key it does not know using the server's own text", () => {
    const skewed: TaskCard = {
      key: "brand_new_task" as unknown as TaskKey,
      label: "新工作",
      guidance: "新的指引。",
      href: "/admin/new",
      metric: { state: "unavailable" },
    };
    const markup = renderAdminInChinese(<TaskOverviewView cards={[skewed]} />);
    expect(markup).toContain("新工作");
    expect(markup).toContain("新的指引。");
    expect(markup).toContain("未能讀取");
  });

  test("shows the server's own Chinese text for every card, and the legacy date", () => {
    const cards = cardsFor("treasurer");
    const markup = renderAdminInChinese(<TaskOverviewView cards={cards} />);
    for (const card of cards) {
      expect(markup, card.key).toContain(card.label);
      expect(markup, card.key).toContain(card.guidance);
    }
    // OLDEST is 02:30Z, 10:30 in Hong Kong, written in the shared admin format.
    expect(markup).toContain("最早：2026年10月1日 (四) 10:30");
    expect(markup).not.toContain("步驟");
    expect(markup).toContain("開啟工作區");
    expect(markup).toContain("未能讀取");
  });
});
