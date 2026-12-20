import { expect, test } from "bun:test";

import { caseFilterSearch, caseRecordHref, readCaseWorkflowReturn } from "./caseReturnState";

const status = "11111111-1111-4111-8111-111111111111";

test("case list filters survive opening a record from a focused page", () => {
  const params = new URLSearchParams({
    owner: "mine",
    status,
    animal: "cat",
    page: "2",
    pageSize: "50",
  });
  expect(caseFilterSearch(params)).toEqual({
    owner: "mine",
    status,
    animal: "cat",
    page: 2,
    pageSize: 50,
  });
  expect(caseRecordHref("case-1", `?${params}`)).toBe(
    `/admin/applications/case-1?owner=mine&status=${status}&animal=cat&page=2&pageSize=50`,
  );
});

test("focus links keep the unassigned queue while the filtered link removes backlog", () => {
  const href = caseRecordHref("case-1", "?owner=unassigned&page=2&backlog=case", {
    guided: true,
    focusQueue: "unassigned",
  });
  const params = new URL(href, "http://record.invalid").searchParams;
  expect(params.get("owner")).toBe("unassigned");
  expect(params.get("page")).toBe("2");
  expect(params.get("backlog")).toBe("case");
  expect(params.get("focus_queue")).toBe("unassigned");
  expect(params.get("workflow")).toBe("case");

  const returnInfo = readCaseWorkflowReturn(
    "?owner=unassigned&page=2&backlog=case&focus_queue=unassigned&workflow=case",
  );
  expect(returnInfo.focusQueue).toBe("unassigned");
  expect(returnInfo.focusHref).toBe("/admin/applications?owner=unassigned&page=2&backlog=case");
  expect(returnInfo.filteredHref).toBe("/admin/applications?owner=unassigned&page=2");
  expect(returnInfo.hasFilterContext).toBe(true);
});

test("overdue follow-ups return to the task list with its due filter", () => {
  const returnInfo = readCaseWorkflowReturn(
    "?due=overdue&priority=high&backlog=case&focus_queue=overdue",
  );
  expect(returnInfo.focusQueue).toBe("overdue");
  expect(returnInfo.focusHref).toBe(
    "/admin/coordinator/tasks?due=overdue&priority=high&backlog=case",
  );
  expect(returnInfo.filteredHref).toBe("/admin/coordinator/tasks?due=overdue&priority=high");
});

test("a direct case link has no filtered-queue context until a filter is supplied", () => {
  const direct = readCaseWorkflowReturn("?workflow=case");
  expect(direct.hasFilterContext).toBe(false);
  expect(direct.focusQueue).toBeNull();
  expect(direct.focusHref).toBeNull();
  expect(direct.filteredHref).toBe("/admin/applications");

  const filtered = readCaseWorkflowReturn("?owner=mine&workflow=case");
  expect(filtered.hasFilterContext).toBe(true);
  expect(filtered.filteredHref).toBe("/admin/applications?owner=mine");
});
