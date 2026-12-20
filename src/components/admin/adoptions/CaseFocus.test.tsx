import { expect, test } from "bun:test";

import { expectNoChineseInCopy, renderAdminInChinese, renderAdminInEnglish } from "../i18n/testing";
import { CaseFocusView } from "./CaseFocus";
import { caseFocusCopy } from "./caseFocusCopy";

const item = {
  id: "case-1",
  title: "Fixture applicant",
  subtitle: "Cat",
  dateLabel: "Submitted 2026-12-01 10:00",
  caseId: "case-1",
};
const handlers = {
  onAssign: () => {},
  onComplete: () => {},
  onReschedule: () => {},
  onSkip: () => {},
  onRestart: () => {},
};

test("English copy has no Chinese text", () => {
  expectNoChineseInCopy(caseFocusCopy.en);
});

test("admin sees only the assignment action for the oldest unassigned case", () => {
  const view = (language: "zh" | "en") => {
    const element = (
      <CaseFocusView
        queue="unassigned"
        action="assign"
        item={item}
        remaining={5}
        pending={false}
        message=""
        canSkip={false}
        skippedCount={0}
        {...handlers}
      />
    );
    return language === "zh" ? renderAdminInChinese(element) : renderAdminInEnglish(element);
  };
  expect(view("zh")).toContain("分派個案");
  expect(view("zh")).toContain("尚餘 5 項");
  const english = view("en");
  expect(english).toContain("Assign case");
  expect(english).toContain("5 remaining");
  expect(english).not.toContain("Mark complete");
  expect(english).not.toContain("Reschedule");
  expect(english).toContain("<details");
  expect(english).not.toContain("<details open");
  expect(english).toContain("Full case record and background");
});

test("staff cannot assign an unassigned case and can skip to another", () => {
  const markup = renderAdminInEnglish(
    <CaseFocusView
      queue="unassigned"
      action="wait-for-admin"
      item={item}
      remaining={2}
      pending={false}
      message=""
      canSkip
      skippedCount={1}
      {...handlers}
    />,
  );
  expect(markup).toContain("Only an administrator can assign a case.");
  expect(markup).not.toContain(">Assign case<");
  expect(markup).toContain("Skip for now");
});

test("overdue follow-up shows complete and reschedule actions", () => {
  const zh = renderAdminInChinese(
    <CaseFocusView
      queue="overdue"
      action="followup"
      item={{ ...item, id: "task-1", title: "Call applicant", dateLabel: "原定截止：2026-12-01" }}
      remaining={4}
      pending={false}
      message=""
      canSkip={false}
      skippedCount={0}
      {...handlers}
    />,
  );
  expect(zh).toContain("清理逾期跟進");
  expect(zh).toContain("標記為已完成");
  expect(zh).toContain("改期");
  expect(zh).not.toContain("分派個案");
});

test("treasurer sees no case content", () => {
  const markup = renderAdminInEnglish(
    <CaseFocusView
      queue="overdue"
      action="hidden"
      item={item}
      remaining={4}
      pending={false}
      message=""
      canSkip={false}
      skippedCount={0}
      {...handlers}
    />,
  );
  expect(markup).toContain("This workspace is not available for your role.");
  expect(markup).not.toContain("Fixture applicant");
});

test("completion bar keeps the filtered queue and completed case record context", () => {
  const markup = renderAdminInEnglish(
    <CaseFocusView
      queue="unassigned"
      action="assign"
      item={{ ...item, id: "case-2", caseId: "case-2" }}
      remaining={1}
      pending={false}
      message=""
      completion={{
        message: "Case assigned. Loading the next one.",
        completedId: "case-1",
        viewHref:
          "/admin/applications/case-1?owner=unassigned&page=2&workflow=case&focus_queue=unassigned",
      }}
      backHref="/admin/applications?owner=unassigned&page=2"
      locationSearch="?owner=unassigned&page=2&backlog=case"
      canSkip={false}
      skippedCount={0}
      {...handlers}
    />,
  );
  expect(markup).toContain("Next item in this queue");
  expect(markup).toContain("Back to filtered queue");
  expect(markup).toContain("View record");
  expect(markup).toContain('href="/admin/applications?owner=unassigned&amp;page=2"');
  const links = [...markup.matchAll(/href="([^"]*)"/g)].map((match) => match[1]);
  const continueLink = links.find(
    (href) =>
      href.includes("focus_queue=unassigned") &&
      href.includes("owner=unassigned") &&
      href.includes("backlog=case") &&
      href.includes("workflow=case"),
  );
  expect(continueLink).toBeDefined();
});

test("completion bar omits Next item when the completed case is still the current item", () => {
  const markup = renderAdminInEnglish(
    <CaseFocusView
      queue="unassigned"
      action="assign"
      item={item}
      remaining={0}
      pending={false}
      message=""
      completion={{ message: "Case assigned.", completedId: "case-1" }}
      backHref="/admin/applications?owner=unassigned"
      canSkip={false}
      skippedCount={0}
      {...handlers}
    />,
  );
  expect(markup).toContain("Case assigned.");
  expect(markup).not.toContain("Next item in this queue");
  expect(markup).toContain("Back to filtered queue");
});
