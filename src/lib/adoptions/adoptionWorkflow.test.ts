import { expect, test } from "bun:test";

import type { AdoptionCaseDetail, CoordinatorStatus, CoordinatorTask } from "./types";
import {
  adoptionApprovalReady,
  adoptionWorkflowStage,
  approvedCaseStatus,
  assessmentNextCaseStatuses,
  completedFollowupStatus,
  nextStageAfterAssignment,
  nextOpenFollowup,
  recommendedNextCaseStatus,
  workflowProgressIndex,
} from "./adoptionWorkflow";

const caseStatus = (
  key: string,
  overrides: Partial<CoordinatorStatus> = {},
): CoordinatorStatus => ({
  id: `status-${key || "blank"}`,
  category: "adoption_case",
  key,
  labelZh: key || "blank",
  labelEn: key || "blank",
  sortOrder:
    key === "new"
      ? 10
      : key === "screening"
        ? 20
        : key === "contacted"
          ? 30
          : key === "home_visit"
            ? 40
            : key === "matching"
              ? 50
              : 60,
  color: "blue",
  isActive: true,
  isSystem: true,
  isClosing: false,
  isFinal: false,
  ...overrides,
});

const followupStatus = (key: "open" | "scheduled" | "completed"): CoordinatorStatus => ({
  id: `followup-${key}`,
  category: "followup",
  key,
  labelZh: key,
  labelEn: key,
  sortOrder: key === "open" ? 10 : key === "scheduled" ? 20 : 30,
  color: "blue",
  isActive: true,
  isSystem: true,
  isClosing: key === "completed",
  isFinal: key === "completed",
});

const task = (overrides: Partial<CoordinatorTask> = {}): CoordinatorTask => ({
  id: "task-1",
  title: "Follow-up",
  status: followupStatus("open"),
  taskType: "followup",
  priority: "normal",
  dueAt: "2026-12-20T08:00:00Z",
  scheduledAt: null,
  completedAt: null,
  assignedTo: null,
  volunteer: null,
  contactChannel: null,
  outcome: null,
  nextStepAt: null,
  remarks: null,
  hasWindowNet: null,
  environment: null,
  score: null,
  createdAt: "2026-12-01T08:00:00Z",
  updatedAt: "2026-12-01T08:00:00Z",
  adoptionCase: null,
  adopterProfile: null,
  animal: null,
  ...overrides,
});

const detail = (overrides: Partial<AdoptionCaseDetail> = {}): AdoptionCaseDetail => ({
  id: "case-1",
  assignedTo: null,
  applicantName: "Fixture applicant",
  applicantPhone: "00000000",
  applicantEmail: null,
  animalType: "cat",
  requestedAnimalName: "Mimi",
  status: caseStatus("new"),
  createdAt: "2026-12-01T08:00:00Z",
  closedAt: null,
  applicantAddress: null,
  housingType: null,
  familySize: null,
  existingPets: null,
  reason: null,
  supporterId: null,
  adopterProfileId: null,
  assessment: {},
  preferences: {},
  matches: [],
  followups: [],
  successfulAdoption: null,
  publicAdoption: null,
  ...overrides,
});

test("stage mapping covers assignment, review, assessment, follow-up, matching, adoption and closed", () => {
  const now = Date.parse("2026-12-18T00:00:00Z");
  expect(adoptionWorkflowStage({ role: "treasurer", adoptionCase: detail(), now })).toBe("hidden");
  expect(adoptionWorkflowStage({ role: "admin", adoptionCase: detail(), now })).toBe("assign");
  expect(adoptionWorkflowStage({ role: "staff", adoptionCase: detail(), now })).toBe(
    "waiting_assignment",
  );

  const assigned = { assignedTo: "actor-1" };
  expect(adoptionWorkflowStage({ role: "staff", adoptionCase: detail({ ...assigned }), now })).toBe(
    "review",
  );
  expect(
    adoptionWorkflowStage({
      role: "staff",
      adoptionCase: detail({ ...assigned, status: caseStatus("screening") }),
      now,
    }),
  ).toBe("assessment");
  expect(
    adoptionWorkflowStage({
      role: "staff",
      adoptionCase: detail({
        ...assigned,
        status: caseStatus("screening"),
        followups: [task({ dueAt: "2026-12-17T00:00:00Z" })],
      }),
      now,
    }),
  ).toBe("followup");
  expect(
    adoptionWorkflowStage({
      role: "staff",
      adoptionCase: detail({ ...assigned, status: caseStatus("home_visit") }),
      now,
    }),
  ).toBe("followup");
  expect(
    adoptionWorkflowStage({
      role: "staff",
      adoptionCase: detail({ ...assigned, status: caseStatus("matching") }),
      now,
    }),
  ).toBe("matching");
  expect(
    adoptionWorkflowStage({
      role: "staff",
      adoptionCase: detail({
        ...assigned,
        status: caseStatus("approved", { isClosing: true, isFinal: true }),
      }),
      now,
    }),
  ).toBe("adoption");
  expect(
    adoptionWorkflowStage({
      role: "staff",
      adoptionCase: detail({ ...assigned, status: caseStatus("rejected", { isClosing: true }) }),
      now,
    }),
  ).toBe("closed");
  expect(
    adoptionWorkflowStage({
      role: "staff",
      adoptionCase: detail({
        ...assigned,
        successfulAdoption: {
          id: "placement-1",
          caseNumber: "HK-2026-001",
          animalId: "animal-1",
          supporterId: "supporter-1",
          adopterProfileId: "adopter-1",
          adoptionFeeCents: null,
          approvalDate: "2026-12-10",
          pickupDate: null,
          returnedAt: null,
          returnReason: null,
        },
      }),
      now,
    }),
  ).toBe("completed");
  expect(
    adoptionWorkflowStage({
      role: "admin",
      adoptionCase: detail({
        status: caseStatus("approved", { isClosing: true, isFinal: true }),
      }),
      now,
    }),
  ).toBe("adoption");
  expect(
    adoptionWorkflowStage({
      role: "staff",
      adoptionCase: detail({ status: caseStatus("rejected", { isClosing: true }) }),
      now,
    }),
  ).toBe("closed");
});

test("assessment and review only offer active non-closing stages after the current stage", () => {
  const statuses: CoordinatorStatus[] = [
    caseStatus("new"),
    caseStatus("screening"),
    caseStatus("contacted"),
    caseStatus("home_visit"),
    caseStatus("matching"),
    caseStatus("approved", { isClosing: true, isFinal: true }),
    caseStatus("closed", { isClosing: true, isFinal: true }),
  ];
  expect(recommendedNextCaseStatus(statuses, statuses[0]!)?.key).toBe("screening");
  expect(assessmentNextCaseStatuses(statuses, statuses[1]!).map((s) => s.key)).toEqual([
    "contacted",
    "home_visit",
    "matching",
  ]);
  expect(approvedCaseStatus(statuses)?.key).toBe("approved");
  expect(completedFollowupStatus([followupStatus("open"), followupStatus("completed")])?.key).toBe(
    "completed",
  );
});

test("joint adoption approval needs exactly one approved match for each animal", () => {
  const approved = {
    isApproved: true,
    status: { key: "approved", isActive: true, isFinal: true },
  };
  const matches = [
    { animalId: "Animal-A", ...approved },
    { animalId: "animal-b", ...approved },
    {
      animalId: "animal-a",
      isApproved: true,
      status: { key: "proposed", isActive: true, isFinal: false },
    },
  ] as AdoptionCaseDetail["matches"];
  expect(adoptionApprovalReady(matches, null)).toBe(true);
  expect(adoptionApprovalReady(matches, ["animal-a", "animal-b"])).toBe(true);
  expect(adoptionApprovalReady(matches, ["animal-a", "animal-c"])).toBe(false);
  expect(adoptionApprovalReady([matches[0]!], null)).toBe(true);
});

test("open follow-ups pick the earliest due task and ignore completed or cancelled tasks", () => {
  const tasks = [
    task({ id: "future", dueAt: "2026-12-20T08:00:00Z", priority: "urgent" }),
    task({
      id: "done",
      dueAt: "2026-12-01T00:00:00Z",
      completedAt: "2026-12-02T00:00:00Z",
      status: followupStatus("completed"),
    }),
    task({
      id: "cancelled",
      dueAt: "2026-12-02T00:00:00Z",
      status: { ...followupStatus("completed"), key: "cancelled", isClosing: true },
    }),
    task({ id: "past", dueAt: "2026-12-05T08:00:00Z", priority: "low" }),
  ];
  expect(nextOpenFollowup(tasks)?.id).toBe("past");
});

test("assignment handoff previews the stage the case enters after a coordinator is assigned", () => {
  expect(nextStageAfterAssignment({ role: "admin", adoptionCase: detail() })).toBe("review");
  expect(
    nextStageAfterAssignment({
      role: "admin",
      adoptionCase: detail({ status: caseStatus("matching") }),
    }),
  ).toBe("matching");
  expect(
    nextStageAfterAssignment({
      role: "admin",
      adoptionCase: detail({ assignedTo: "coordinator-1", status: caseStatus("screening") }),
    }),
  ).toBe("assessment");
  expect(nextStageAfterAssignment({ role: "treasurer", adoptionCase: detail() })).toBe("hidden");
});

test("progress indicator maps every workflow stage to its place on the guided path", () => {
  expect(workflowProgressIndex("hidden")).toBeNull();
  expect(workflowProgressIndex("assign")).toBe(0);
  expect(workflowProgressIndex("waiting_assignment")).toBe(0);
  expect(workflowProgressIndex("review")).toBe(1);
  expect(workflowProgressIndex("assessment")).toBe(2);
  expect(workflowProgressIndex("followup")).toBe(3);
  expect(workflowProgressIndex("matching")).toBe(4);
  expect(workflowProgressIndex("adoption")).toBe(5);
  expect(workflowProgressIndex("completed")).toBe(6);
  expect(workflowProgressIndex("closed")).toBe(6);
});
