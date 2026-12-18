import { describe, expect, test } from "bun:test";

import {
  createAdoptionCoordinatorService,
  type AdoptionCoordinatorRepository,
  type CoordinatorOpsRepositoryMethods,
} from "./service";
import type { CoordinatorStatus, CoordinatorTask, CoordinatorTaskExportRow } from "./types";
import { createAdopterHandlers } from "./http/adopterHandlers.server";

const adminId = "11111111-2222-4333-8444-555555555555";
const caseId = "22222222-3333-4333-8444-555555555555";
const statusId = "33333333-4444-4333-8444-555555555555";
const matchStatusId = "44444444-5555-4333-8444-555555555555";
const followupStatusId = "55555555-6666-4333-8444-555555555555";
const finalOutcomeStatusId = "66666666-7777-4333-8444-555555555555";
const animalId = "77777777-8888-4333-8444-555555555555";
const matchId = "88888888-9999-4333-8444-555555555555";
const adopterProfileId = "99999999-aaaa-4333-8444-555555555555";

function manualCaseInput() {
  return {
    identity: {
      kind: "existing_adopter",
      adopterProfileId,
    },
    case: {
      initialStatusId: statusId,
      animalType: "cat",
      applicantName: "Ada",
      applicantPhone: "9123 4567",
      preferences: {},
    },
  };
}

function status(overrides: Partial<CoordinatorStatus> = {}): CoordinatorStatus {
  return {
    id: statusId,
    category: "adoption_case",
    key: "new",
    labelZh: "新申請",
    labelEn: "New",
    sortOrder: 10,
    color: "blue",
    isActive: true,
    isSystem: true,
    isClosing: false,
    isFinal: false,
    ...overrides,
  };
}

function task(overrides: Partial<CoordinatorTask> = {}): CoordinatorTask {
  return {
    id: "followup-1",
    title: "Home visit",
    status: status({ id: followupStatusId, category: "followup", key: "scheduled" }),
    taskType: "followup",
    priority: "normal",
    dueAt: null,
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
    createdAt: "2026-06-27T08:00:00.000Z",
    updatedAt: "2026-06-27T08:00:00.000Z",
    adoptionCase: {
      id: caseId,
      applicantName: "Ada",
      animalType: "cat",
    },
    adopterProfile: null,
    animal: null,
    ...overrides,
  };
}

function createRepo(
  overrides: Partial<AdoptionCoordinatorRepository & CoordinatorOpsRepositoryMethods> = {},
): AdoptionCoordinatorRepository &
  CoordinatorOpsRepositoryMethods & { calls: Array<{ name: string; payload?: unknown }> } {
  const calls: Array<{ name: string; payload?: unknown }> = [];

  return {
    calls,
    async listStatuses(category) {
      calls.push({ name: "listStatuses", payload: category });
      return [status()];
    },
    async getStatus(id) {
      calls.push({ name: "getStatus", payload: id });
      if (id === matchStatusId) return status({ id, category: "match", key: "approved" });
      if (id === followupStatusId) return status({ id, category: "followup", key: "scheduled" });
      if (id === finalOutcomeStatusId) {
        return status({ id, category: "final_outcome", key: "adopted", isFinal: true });
      }
      return status({ id });
    },
    async createStatus(input) {
      calls.push({ name: "createStatus", payload: input });
      return status({ ...input, id: "55555555-6666-4333-8444-555555555555", isSystem: false });
    },
    async updateStatus(id, input) {
      calls.push({ name: "updateStatus", payload: { id, input } });
      return status({ id, ...input });
    },
    async deleteStatus(id, _actorUserId, reason) {
      calls.push({ name: "deleteStatus", payload: { id, reason } });
    },
    async listAnimalPipeline(input) {
      calls.push({ name: "listAnimalPipeline", payload: input });
      return { animals: [], total: 0, page: input.page, pageSize: input.pageSize };
    },
    async listMatchableAnimals() {
      calls.push({ name: "listMatchableAnimals" });
      return [];
    },
    async listAnimalPositions() {
      calls.push({ name: "listAnimalPositions" });
      return [];
    },
    async listArrivalSources() {
      calls.push({ name: "listArrivalSources" });
      return [];
    },
    async listCases(input) {
      calls.push({ name: "listCases", payload: input });
      return { cases: [], total: 0 };
    },
    async listIntakeItems(input) {
      calls.push({ name: "listIntakeItems", payload: input });
      return { items: [], total: 0 };
    },
    async listAdopters(input) {
      calls.push({ name: "listAdopters", payload: input });
      return { adopters: [], total: 0 };
    },
    async searchManualCaseIdentity(input) {
      calls.push({ name: "searchManualCaseIdentity", payload: input });
      return { candidates: [], total: 0 };
    },
    async recordAdoptionReturn(input) {
      calls.push({ name: "recordAdoptionReturn", payload: input });
      return { id: input.successfulAdoptionId, returnedAt: "2026-11-01T00:00:00.000Z" };
    },
    async createManualCase(input) {
      calls.push({ name: "createManualCase", payload: input });
      return {
        caseId,
        supporterId: "supporter-1",
        adopterProfileId,
        taskId: null,
      };
    },
    async listCoordinatorExportHistory(input) {
      calls.push({ name: "listCoordinatorExportHistory", payload: input });
      return { exports: [], total: 0 };
    },
    async getCoordinatorMonthlySummary(input) {
      calls.push({ name: "getCoordinatorMonthlySummary", payload: input });
      return {
        month: input.month,
        publicIntakeCases: 0,
        manualIntakeCases: 0,
        successfulAdoptions: 0,
        openCases: 0,
        overdueTasks: 0,
        exportsRun: 0,
      };
    },
    async getCoordinatorExportAuditRow(id) {
      calls.push({ name: "getCoordinatorExportAuditRow", payload: id });
      return null;
    },
    async listCaseExportRows(input) {
      calls.push({ name: "listCaseExportRows", payload: input });
      return [];
    },
    async listAdopterExportRows(input) {
      calls.push({ name: "listAdopterExportRows", payload: input });
      return [];
    },
    async listSuccessfulAdoptionExportRows(input) {
      calls.push({ name: "listSuccessfulAdoptionExportRows", payload: input });
      return [];
    },
    async listAnimalExportRows(input) {
      calls.push({ name: "listAnimalExportRows", payload: input });
      return [];
    },
    async listTaskExportRows(input) {
      calls.push({ name: "listTaskExportRows", payload: input });
      return [];
    },
    async getAdopterDetail(id) {
      calls.push({ name: "getAdopterDetail", payload: id });
      return id === adopterProfileId
        ? {
            id: adopterProfileId,
            supporterId: "supporter-1",
            displayName: "Ada",
            email: "ada@example.test",
            phone: "61234567",
            livingArea: "Kowloon",
            isBlacklisted: false,
            openCaseCount: 1,
            successfulAdoptionCount: 0,
            openTaskCount: 1,
            latestCaseAt: "2026-06-27T08:00:00.000Z",
            latestCase: null,
            nameEnglish: "Ada",
            nameChinese: null,
            gender: null,
            birthday: null,
            occupation: null,
            facebook: null,
            householdSize: null,
            monthlyHouseholdIncome: null,
            address: null,
            floorArea: null,
            blacklistReason: null,
            emailConsent: null,
            whatsappConsent: null,
            cases: [],
            successfulAdoptions: [],
            tasks: [],
          }
        : null;
    },
    async getCaseDetail(id) {
      calls.push({ name: "getCaseDetail", payload: id });
      return null;
    },
    async listTasks(input) {
      calls.push({ name: "listTasks", payload: input });
      return { tasks: [], total: 0 };
    },
    async getTask(id) {
      calls.push({ name: "getTask", payload: id });
      return null;
    },
    async createTask(input) {
      calls.push({ name: "createTask", payload: input });
      return { id: "followup-1" };
    },
    async updateTask(input) {
      calls.push({ name: "updateTask", payload: input });
      return { id: input.taskId };
    },
    async changeCaseStatus(input) {
      calls.push({ name: "changeCaseStatus", payload: input });
    },
    async insertAuditLog(input) {
      calls.push({ name: "insertAuditLog", payload: input });
    },
    async createMatch(input) {
      calls.push({ name: "createMatch", payload: input });
      return { id: "match-1" };
    },
    async saveAssessment(input) {
      calls.push({ name: "saveAssessment", payload: input });
      return {
        id: input.caseId,
        statusId: input.statusId,
        assessmentRevision: input.expectedRevision + 1,
        assessment: { summary: input.summary },
      };
    },
    async reviseMatch(input) {
      calls.push({ name: "reviseMatch", payload: input });
      return {
        id: input.matchId,
        statusId: input.statusId,
        revision: input.expectedRevision + 1,
      };
    },
    async createCaseFromPublicApplication(input) {
      calls.push({ name: "createCaseFromPublicApplication", payload: input });
      return { id: caseId };
    },
    async finalizeAdoption(input) {
      calls.push({ name: "finalizeAdoption", payload: input });
      return { id: "success-1" };
    },
    ...overrides,
  };
}

function setup(
  overrides: Partial<AdoptionCoordinatorRepository & CoordinatorOpsRepositoryMethods> = {},
) {
  const repo = createRepo(overrides);
  return {
    repo,
    service: createAdoptionCoordinatorService({ repo }),
    calls: repo.calls,
  };
}

describe("createAdoptionCoordinatorService", () => {
  test("My cases uses only the authenticated actor and keeps the overdue filter", async () => {
    const { service, calls } = setup();
    await service.listCases({ owner: "mine", ownerUserId: caseId, overdue: "true" }, adminId);
    expect(calls[0]).toMatchObject({
      name: "listCases",
      payload: { owner: "mine", ownerUserId: adminId, overdue: true },
    });
    expect(() => service.listCases({ owner: "mine" })).toThrow("Missing case owner");
    expect(() => service.listCases({ owner: "invalid" }, adminId)).toThrow();
  });

  test("creates manual case after validating active case status", async () => {
    const repo = createRepo({
      async getStatus(id) {
        repo.calls.push({ name: "getStatus", payload: id });
        return status({ id, category: "adoption_case", isActive: true });
      },
      async createManualCase(input) {
        repo.calls.push({ name: "createManualCase", payload: input });
        return {
          caseId: "66666666-7777-4333-8444-555555555555",
          supporterId: "22222222-3333-4333-8444-555555555555",
          adopterProfileId: "55555555-6666-4333-8444-555555555555",
          taskId: null,
        };
      },
    });
    const service = createAdoptionCoordinatorService({ repo });

    const result = await service.createManualCase({
      actorUserId: adminId,
      input: manualCaseInput(),
    });

    expect(result.caseId).toBe("66666666-7777-4333-8444-555555555555");
    expect(repo.calls.find((call) => call.name === "createManualCase")?.payload).toMatchObject({
      actorUserId: adminId,
      case: { source: "manual_intake" },
    });
  });

  test("rejects manual case creation with inactive or non-case status", async () => {
    const nonCaseRepo = createRepo({
      async getStatus(id) {
        nonCaseRepo.calls.push({ name: "getStatus", payload: id });
        return status({ id, category: "followup", isActive: true });
      },
    });
    const inactiveRepo = createRepo({
      async getStatus(id) {
        inactiveRepo.calls.push({ name: "getStatus", payload: id });
        return status({ id, category: "adoption_case", isActive: false });
      },
    });

    await expect(
      createAdoptionCoordinatorService({ repo: nonCaseRepo }).createManualCase({
        actorUserId: adminId,
        input: manualCaseInput(),
      }),
    ).rejects.toThrow("Invalid case status");
    await expect(
      createAdoptionCoordinatorService({ repo: inactiveRepo }).createManualCase({
        actorUserId: adminId,
        input: manualCaseInput(),
      }),
    ).rejects.toThrow("Inactive case status");

    expect(nonCaseRepo.calls.map((call) => call.name)).toEqual(["getStatus"]);
    expect(inactiveRepo.calls.map((call) => call.name)).toEqual(["getStatus"]);
  });

  test("BUG-41: manual intake refuses a closing initial status before creating the case", async () => {
    const repo = createRepo({
      async getStatus(id) {
        repo.calls.push({ name: "getStatus", payload: id });
        return status({ id, key: "rejected", isClosing: true, isFinal: true });
      },
    });

    await expect(
      createAdoptionCoordinatorService({ repo }).createManualCase({
        actorUserId: adminId,
        input: manualCaseInput(),
      }),
    ).rejects.toThrow("Closing case status not allowed at intake");

    expect(repo.calls.map((call) => call.name)).toEqual(["getStatus"]);
  });

  test("lists coordinator export history with normalized filters", async () => {
    const { service, calls } = setup();

    await expect(
      service.listCoordinatorExportHistory({
        month: "2026-06",
        kind: "cases",
        actor: " Ada ",
        page: "2",
      }),
    ).resolves.toEqual({ exports: [], total: 0 });

    expect(calls.at(-1)?.payload).toMatchObject({
      month: "2026-06",
      kind: "cases",
      actor: "Ada",
      page: 2,
    });
  });

  test("regenerates coordinator exports from audit metadata and audits regeneration", async () => {
    const auditLogId = "aaaaaaaa-bbbb-4333-8444-555555555555";
    const { service, calls } = setup({
      async getCoordinatorExportAuditRow(id) {
        calls.push({ name: "getCoordinatorExportAuditRow", payload: id });
        return {
          id,
          actorUserId: adminId,
          actorLabel: null,
          action: "coordinator_export.cases",
          kind: "cases",
          rowCount: 1,
          filters: { openOnly: true },
          sourceRoute: "/api/admin/adoptions/exports/cases.csv",
          timestamp: "2026-06-28T00:00:00.000Z",
        };
      },
      async listCaseExportRows(input) {
        calls.push({ name: "listCaseExportRows", payload: input });
        return [];
      },
    });

    const result = await service.regenerateCoordinatorExport({
      actorUserId: "99999999-aaaa-4333-8444-555555555555",
      auditLogId,
    });

    expect(result.filename).toBe("coordinator-cases.csv");
    expect(calls).toContainEqual(
      expect.objectContaining({
        name: "insertAuditLog",
        payload: expect.objectContaining({
          action: "coordinator_export.regenerate",
          entity: "coordinator_export",
          entity_id: auditLogId,
          detail: {
            kind: "cases",
            filters: { openOnly: true },
            rowCount: 0,
            sourceAuditLogId: auditLogId,
            sourceRoute: `/api/admin/adoptions/reports/exports/${auditLogId}/download`,
          },
        }),
      }),
    );
  });

  test("BUG-21: an export of exactly 1,000 rows ends cleanly when the next page is out of range", async () => {
    // listTaskExportRows and listAdopterExportRows read with count: "exact", so PostgREST
    // answers a page that starts past the last row with 416 / PGRST103 rather than [].
    const taskRow = (index: number): CoordinatorTaskExportRow => ({
      taskId: `task-${index}`,
      title: "Follow up",
      status: "open",
      priority: "normal",
      dueAt: null,
      completedAt: null,
      adoptionCaseId: null,
      adopterProfileId: null,
      animalId: null,
      assignedTo: null,
      volunteer: null,
      contactChannel: null,
      outcome: null,
      remarks: null,
    });
    const { service } = setup({
      async listTaskExportRows(input) {
        if (input.page === 1) return Array.from({ length: 1000 }, (_, index) => taskRow(index));
        throw { code: "PGRST103", message: "Requested range not satisfiable" };
      },
    });

    const result = await service.exportCoordinatorCsv({
      actorUserId: adminId,
      kind: "tasks",
      rawSearch: {},
    });

    expect(result.rowCount).toBe(1000);
  });

  test("BUG-20: one regenerate writes exactly one audit row", async () => {
    const auditLogId = "aaaaaaaa-bbbb-4333-8444-555555555555";
    const { service, calls } = setup({
      async getCoordinatorExportAuditRow(id) {
        return {
          id,
          actorUserId: adminId,
          actorLabel: null,
          action: "coordinator_export.cases",
          kind: "cases",
          rowCount: 0,
          filters: { openOnly: true },
          sourceRoute: "/api/admin/adoptions/exports/cases.csv",
          timestamp: "2026-06-28T00:00:00.000Z",
        };
      },
      async listCaseExportRows() {
        return [];
      },
    });

    await service.regenerateCoordinatorExport({
      actorUserId: "99999999-aaaa-4333-8444-555555555555",
      auditLogId,
    });

    const audits = calls.filter((call) => call.name === "insertAuditLog");
    expect(audits).toHaveLength(1);
    expect(audits[0]?.payload).toMatchObject({ action: "coordinator_export.regenerate" });
  });

  test("reports missing coordinator ops repository methods clearly", async () => {
    const { searchManualCaseIdentity, ...repoWithoutOps } = createRepo();

    expect(() =>
      createAdoptionCoordinatorService({ repo: repoWithoutOps }).searchManualCaseIdentity({
        q: "Ada",
      }),
    ).toThrow("Coordinator ops repository method unavailable: searchManualCaseIdentity");

    expect(searchManualCaseIdentity).toBeFunction();
  });

  test("preserves coordinator ops repository method receiver", async () => {
    const repo = createRepo({
      async searchManualCaseIdentity(
        this: { calls: Array<{ name: string; payload?: unknown }> },
        input,
      ) {
        this.calls.push({ name: "searchManualCaseIdentityWithThis", payload: input });
        return { candidates: [], total: this.calls.length };
      },
    });
    const service = createAdoptionCoordinatorService({ repo });

    await expect(service.searchManualCaseIdentity({ q: " Ada " })).resolves.toEqual({
      candidates: [],
      total: 1,
    });
    expect(repo.calls).toContainEqual({
      name: "searchManualCaseIdentityWithThis",
      payload: { q: "Ada", page: 1, pageSize: 10 },
    });
  });

  // required-reason: successful_adoption.return
  test("BUG-33: recording a return needs a reason and passes the trimmed reason on", async () => {
    const adoptionId = "abababab-cdcd-4333-8444-555555555555";
    const repo = createRepo({
      async recordAdoptionReturn(input) {
        repo.calls.push({ name: "recordAdoptionReturn", payload: input });
        return { id: adoptionId, returnedAt: "2026-11-01T00:00:00.000Z" };
      },
    });
    const service = createAdoptionCoordinatorService({ repo });

    for (const input of [{}, { reason: "" }, { reason: "   " }, { reason: "x".repeat(501) }]) {
      await expect(
        service.recordAdoptionReturn({
          actorUserId: adminId,
          successfulAdoptionId: adoptionId,
          input,
        }),
      ).rejects.toThrow("reason_required");
    }
    expect(repo.calls.filter((call) => call.name === "recordAdoptionReturn")).toEqual([]);

    await expect(
      service.recordAdoptionReturn({
        actorUserId: adminId,
        successfulAdoptionId: adoptionId,
        input: { reason: "  Returned: allergy  ", returnedAt: "2026-11-01T08:00:00+08:00" },
      }),
    ).resolves.toEqual({ id: adoptionId, returnedAt: "2026-11-01T00:00:00.000Z" });
    expect(repo.calls).toContainEqual({
      name: "recordAdoptionReturn",
      payload: {
        actorUserId: adminId,
        successfulAdoptionId: adoptionId,
        reason: "Returned: allergy",
        returnedAt: "2026-11-01T08:00:00+08:00",
      },
    });
  });

  test("BUG-37: identity search needs a query of at least three characters", async () => {
    const repo = createRepo();
    const service = createAdoptionCoordinatorService({ repo });
    // No query, a blank one, or one below the minimum never reaches the database.
    for (const search of [{}, { q: "" }, { q: "   " }, { q: " ab " }, { page: "3" }]) {
      expect(() => service.searchManualCaseIdentity(search)).toThrow();
    }
    expect(repo.calls.filter((call) => call.name === "searchManualCaseIdentity")).toEqual([]);

    await service.searchManualCaseIdentity({ q: " abc ", page: "2" });
    expect(repo.calls).toContainEqual({
      name: "searchManualCaseIdentity",
      payload: { q: "abc", page: 2, pageSize: 10 },
    });
  });

  test("BUG-37: a short identity search is a 400 from the API", async () => {
    const repo = createRepo();
    const handlers = createAdopterHandlers({
      requireCoordinator: async () => ({
        id: "staff-row",
        authUserId: adminId,
        email: "staff@example.com",
        role: "staff",
        status: "active",
      }),
      service: createAdoptionCoordinatorService({ repo }),
    });
    for (const query of ["", "?page=2", "?q=ab"]) {
      const response = await handlers.searchManualCaseIdentity({
        request: new Request(
          `https://example.test/api/admin/adoptions/intake/identity-search${query}`,
        ),
      });
      expect(response.status).toBe(400);
    }
    expect(repo.calls.filter((call) => call.name === "searchManualCaseIdentity")).toEqual([]);
  });

  test("exports coordinator CSV and audits row count", async () => {
    const { service, calls } = setup();

    const result = await service.exportCoordinatorCsv({
      actorUserId: adminId,
      kind: "adopters",
      rawSearch: { q: "Ada" },
    });

    expect(result).toEqual({
      csv: "adopter_profile_id,supporter_id,display_name,email,phone,living_area,is_blacklisted,open_case_count,successful_adoption_count,open_task_count,latest_case_at",
      filename: "coordinator-adopters.csv",
      rowCount: 0,
    });
    expect(calls).toContainEqual({
      name: "insertAuditLog",
      payload: expect.objectContaining({
        action: "coordinator_export.adopters",
        entity: "coordinator_export",
        entity_id: "adopters",
        detail: {
          filters: {
            q: "Ada",
            blacklisted: "all",
            hasOpenCases: false,
            hasOpenTasks: false,
            page: 1,
            pageSize: 1000,
          },
          rowCount: 0,
        },
      }),
    });
  });

  test("exports paginated coordinator CSV kinds from the first capped page", async () => {
    const { service, calls } = setup();

    await service.exportCoordinatorCsv({
      actorUserId: adminId,
      kind: "cases",
      rawSearch: { q: "Milo", page: "4", pageSize: "5" },
    });
    await service.exportCoordinatorCsv({
      actorUserId: adminId,
      kind: "tasks",
      rawSearch: { q: "call", page: "3", pageSize: "10" },
    });

    expect(calls).toContainEqual({
      name: "listCaseExportRows",
      payload: {
        q: "Milo",
        openOnly: false,
        page: 1,
        pageSize: 1000,
      },
    });
    expect(calls).toContainEqual({
      name: "insertAuditLog",
      payload: expect.objectContaining({
        action: "coordinator_export.cases",
        detail: {
          filters: {
            q: "Milo",
            openOnly: false,
            page: 1,
            pageSize: 1000,
          },
          rowCount: 0,
        },
      }),
    });
    expect(calls).toContainEqual({
      name: "listTaskExportRows",
      payload: {
        q: "call",
        due: "all",
        openOnly: false,
        page: 1,
        pageSize: 1000,
      },
    });
    expect(calls).toContainEqual({
      name: "insertAuditLog",
      payload: expect.objectContaining({
        action: "coordinator_export.tasks",
        detail: {
          filters: {
            q: "call",
            due: "all",
            openOnly: false,
            page: 1,
            pageSize: 1000,
          },
          rowCount: 0,
        },
      }),
    });
  });

  test("exports global coordinator CSV kinds with capped audit filters", async () => {
    const { service, calls } = setup();

    await service.exportCoordinatorCsv({
      actorUserId: adminId,
      kind: "successful-adoptions",
      rawSearch: { page: "3", pageSize: "25" },
    });

    expect(calls).toContainEqual({
      name: "listSuccessfulAdoptionExportRows",
      payload: { page: 1, pageSize: 1000 },
    });
    expect(calls).toContainEqual({
      name: "insertAuditLog",
      payload: expect.objectContaining({
        action: "coordinator_export.successful-adoptions",
        detail: { filters: { page: 1, pageSize: 1000 }, rowCount: 0 },
      }),
    });
  });

  test("exports animal CSV with active pipeline filters and capped page", async () => {
    const { service, calls } = setup();

    await service.exportCoordinatorCsv({
      actorUserId: adminId,
      kind: "animals",
      rawSearch: {
        q: " Foster ",
        status: "fostered",
        type: "cat",
        adoptable: "not_adoptable",
        supportPool: "inside",
        positionId: "none",
        page: "2",
        pageSize: "50",
      },
    });

    expect(calls).toContainEqual({
      name: "listAnimalExportRows",
      payload: {
        q: "Foster",
        animalId: undefined,
        status: "fostered",
        type: "cat",
        adoptable: "not_adoptable",
        supportPool: "inside",
        positionId: "none",
        page: 1,
        pageSize: 1000,
      },
    });
    expect(calls).toContainEqual({
      name: "insertAuditLog",
      payload: expect.objectContaining({
        action: "coordinator_export.animals",
        detail: {
          filters: {
            q: "Foster",
            animalId: undefined,
            status: "fostered",
            type: "cat",
            adoptable: "not_adoptable",
            supportPool: "inside",
            positionId: "none",
            page: 1,
            pageSize: 1000,
          },
          rowCount: 0,
        },
      }),
    });
  });

  test("returns animal pipeline rows after normalized filters", async () => {
    const { service, calls } = setup();

    await service.listAnimalPipeline({
      q: " Mochi ",
      animalId,
      status: "available",
      type: "cat",
      adoptable: "adoptable",
      supportPool: "outside",
      positionId: "none",
      page: "2",
      pageSize: "50",
    });

    expect(calls).toContainEqual({
      name: "listAnimalPipeline",
      payload: {
        q: "Mochi",
        animalId,
        status: "available",
        type: "cat",
        adoptable: "adoptable",
        supportPool: "outside",
        positionId: "none",
        page: 2,
        pageSize: 50,
      },
    });
  });

  test("refuses a non-UUID animal pipeline animalId before the repository runs", async () => {
    const { service, calls } = setup();

    await expect((async () => service.listAnimalPipeline({ animalId: "foo" }))()).rejects.toThrow();
    expect(calls.some((call) => call.name === "listAnimalPipeline")).toBe(false);
  });

  test("passes the animal lookup reads through to the repository", async () => {
    const matchable = {
      id: animalId,
      name: "Mochi",
      name_en: "Mochi",
      type: "cat",
      status: "available",
    };
    const position = {
      id: "12345678-aaaa-4333-8444-555555555555",
      name: "Foster home",
      type: "foster",
      for_cat: true,
      for_dog: false,
      address: null,
      contact_person: null,
      phone: null,
      email: null,
      is_active: true,
    };
    const source = {
      id: "87654321-bbbb-4333-8444-555555555555",
      name_zh: "街頭救援",
      name_en: null,
      is_active: true,
    };
    const repo = createRepo({
      async listMatchableAnimals() {
        repo.calls.push({ name: "listMatchableAnimals" });
        return [matchable];
      },
      async listAnimalPositions() {
        repo.calls.push({ name: "listAnimalPositions" });
        return [position];
      },
      async listArrivalSources() {
        repo.calls.push({ name: "listArrivalSources" });
        return [source];
      },
    });
    const service = createAdoptionCoordinatorService({ repo });

    expect(await service.listMatchableAnimals()).toEqual([matchable]);
    expect(await service.listAnimalPositions()).toEqual([position]);
    expect(await service.listArrivalSources()).toEqual([source]);
    expect(repo.calls.map((call) => call.name)).toEqual([
      "listMatchableAnimals",
      "listAnimalPositions",
      "listArrivalSources",
    ]);
  });

  test("lists adopters with normalized filters", async () => {
    const { service, calls } = setup();

    await service.listAdopters({
      q: " Ada ",
      blacklisted: "no",
      hasOpenCases: "true",
      hasOpenTasks: "",
      page: "2",
      pageSize: "50",
    });

    expect(calls).toContainEqual({
      name: "listAdopters",
      payload: {
        q: "Ada",
        blacklisted: "no",
        hasOpenCases: true,
        hasOpenTasks: false,
        page: 2,
        pageSize: 50,
      },
    });
  });

  test("lists animal pipeline rows with normalized filters", async () => {
    const { service, calls } = setup();

    await expect(
      service.listAnimalPipeline({
        q: " Mochi ",
        status: "available",
        type: "cat",
        adoptable: "not_adoptable",
        supportPool: "inside",
        positionId: "none",
        page: "2",
        pageSize: "50",
      }),
    ).resolves.toEqual({ animals: [], total: 0, page: 2, pageSize: 50 });

    expect(calls.at(-1)).toEqual({
      name: "listAnimalPipeline",
      payload: {
        q: "Mochi",
        animalId: undefined,
        status: "available",
        type: "cat",
        adoptable: "not_adoptable",
        supportPool: "inside",
        positionId: "none",
        page: 2,
        pageSize: 50,
      },
    });
  });

  test("lists intake items with normalized filters and open-only default", async () => {
    const { service, calls } = setup();

    await service.listIntakeItems({
      lane: "photos_to_review",
    });
    await service.listIntakeItems({
      lane: "needs_followup",
      openOnly: "false",
    });

    expect(calls).toContainEqual({
      name: "listIntakeItems",
      payload: { lane: "photos_to_review", openOnly: true, page: 1, pageSize: 25 },
    });
    expect(calls).toContainEqual({
      name: "listIntakeItems",
      payload: { lane: "needs_followup", openOnly: false, page: 1, pageSize: 25 },
    });
  });

  test("returns adopter detail from repository", async () => {
    const { service } = setup();

    await expect(service.getAdopterDetail(adopterProfileId)).resolves.toMatchObject({
      id: adopterProfileId,
      displayName: "Ada",
    });
  });

  test("creates coordinator cases from normalized public applications", async () => {
    const publicApplicationId = "99999999-aaaa-4bbb-8ccc-dddddddddddd";
    const repo = createRepo();
    const service = createAdoptionCoordinatorService({ repo });

    await expect(
      service.createCaseFromPublicApplication({
        publicApplicationId,
        input: {
          animal_id: animalId,
          animal_name: "Mochi",
          animal_type: "cat",
          applicant_name: " Ada ",
          phone: " 9123 4567 ",
          email: "ADA@EXAMPLE.COM",
          address: "  HK Island  ",
          housing_type: "私人樓宇",
          family_size: 3,
          existing_pets: "   ",
          reason: " I can provide a safe home. ",
          preferences: {
            language: "en",
            rankedAnimals: [{ animalName: "Mochi", rank: 1 }],
          },
        },
      }),
    ).resolves.toEqual({ id: caseId });

    expect(repo.calls).toEqual([
      {
        name: "createCaseFromPublicApplication",
        payload: {
          publicApplicationId,
          requestedAnimalId: animalId,
          animalType: "cat",
          applicantName: "Ada",
          applicantPhone: "9123 4567",
          applicantEmail: "ada@example.com",
          applicantAddress: "HK Island",
          housingType: "私人樓宇",
          familySize: 3,
          existingPets: null,
          reason: "I can provide a safe home.",
          preferences: {
            animalName: "Mochi",
            language: "en",
            rankedAnimals: [{ animalName: "Mochi", rank: 1 }],
          },
        },
      },
    ]);
  });

  test("prevents deleting system statuses before repository mutation", async () => {
    const repo = createRepo();
    const service = createAdoptionCoordinatorService({ repo });

    await expect(
      service.deleteStatus({ actorUserId: adminId, statusId, reason: "retired" }),
    ).rejects.toThrow("System statuses cannot be deleted");

    expect(repo.calls.map((call) => call.name)).toEqual(["getStatus"]);
  });

  // required-reason: coordinator_status.delete
  test("a status delete passes the trimmed reason to the repository", async () => {
    const repo = createRepo({ getStatus: async (id) => status({ id, isSystem: false }) });
    const service = createAdoptionCoordinatorService({ repo });

    await service.deleteStatus({ actorUserId: adminId, statusId, reason: "  merged  " });

    expect(repo.calls.find((call) => call.name === "deleteStatus")?.payload).toEqual({
      id: statusId,
      reason: "merged",
    });
  });

  test("a status delete with a blank or over-long reason is rejected before any repository call", async () => {
    const repo = createRepo();
    const service = createAdoptionCoordinatorService({ repo });

    for (const reason of ["   ", "x".repeat(501)]) {
      await expect(
        service.deleteStatus({ actorUserId: adminId, statusId, reason }),
      ).rejects.toThrow();
    }
    expect(repo.calls).toEqual([]);
  });

  test("changes case status through one atomic repository method", async () => {
    const repo = createRepo();
    const service = createAdoptionCoordinatorService({
      repo,
      now: () => new Date("2026-06-26T08:30:00.000Z"),
    });

    await service.changeCaseStatus({
      actorUserId: adminId,
      caseId,
      input: { statusId, note: "Phone screening completed" },
    });

    expect(repo.calls.map((call) => call.name)).toEqual(["getStatus", "changeCaseStatus"]);
    expect(repo.calls[1].payload).toEqual({
      caseId,
      statusId,
      closedAt: null,
      actorUserId: adminId,
      note: "Phone screening completed",
    });
  });

  describe("closing or rejecting a case needs a reason", () => {
    const closingRepo = () =>
      createRepo({
        async getStatus(id) {
          return status({ id, isClosing: true });
        },
      });

    // required-reason: adoption_case.close
    test("a closing status with no note is refused before the repository is called", async () => {
      const repo = closingRepo();
      const service = createAdoptionCoordinatorService({ repo });

      await expect(
        service.changeCaseStatus({ actorUserId: adminId, caseId, input: { statusId } }),
      ).rejects.toThrow("reason_required");
      expect(repo.calls.map((call) => call.name)).toEqual([]);
    });

    // required-reason: adoption_case.close
    test("a whitespace-only note on a closing status is refused", async () => {
      const repo = closingRepo();
      const service = createAdoptionCoordinatorService({ repo });

      await expect(
        service.changeCaseStatus({
          actorUserId: adminId,
          caseId,
          input: { statusId, note: "   " },
        }),
      ).rejects.toThrow("reason_required");
      expect(repo.calls.map((call) => call.name)).toEqual([]);
    });

    // required-reason: adoption_case.close
    test("a closing status with a note reaches the repository trimmed", async () => {
      const repo = closingRepo();
      const service = createAdoptionCoordinatorService({
        repo,
        now: () => new Date("2026-06-26T08:30:00.000Z"),
      });

      const reason = " applicant withdrew ";
      await service.changeCaseStatus({
        actorUserId: adminId,
        caseId,
        input: { statusId, note: reason },
      });

      // The closing reason travels as the note, trimmed.
      expect(repo.calls.find((call) => call.name === "changeCaseStatus")?.payload).toEqual({
        caseId,
        statusId,
        closedAt: "2026-06-26T08:30:00.000Z",
        actorUserId: adminId,
        note: reason.trim(),
      });
    });

    test("closed to rejected passes the candidate close time; the RPC keeps the first one", async () => {
      // The service cannot see the case's current status, so it always offers the close time
      // for a closing move; change_adoption_case_status ignores it when the case is already
      // closed (20261125172000, caseKeepsClosedAt.migration.test.ts).
      const repo = closingRepo();
      const service = createAdoptionCoordinatorService({
        repo,
        now: () => new Date("2026-11-25T09:00:00.000Z"),
      });

      await service.changeCaseStatus({
        actorUserId: adminId,
        caseId,
        input: { statusId, note: "Rejected after closing" },
      });

      expect(repo.calls.find((call) => call.name === "changeCaseStatus")?.payload).toMatchObject({
        closedAt: "2026-11-25T09:00:00.000Z",
      });
    });

    // required-reason: adoption_case.close
    test("a status that does not close a case keeps its note optional", async () => {
      const repo = createRepo();
      const service = createAdoptionCoordinatorService({ repo });

      const refusal = await service
        .changeCaseStatus({ actorUserId: adminId, caseId, input: { statusId } })
        .then(
          () => null,
          (error: unknown) => (error instanceof Error ? error.message : String(error)),
        );

      // A status that does not close the case is never refused for a missing reason.
      expect(refusal).not.toBe("reason_required");
      expect(refusal).toBeNull();
      expect(repo.calls.find((call) => call.name === "changeCaseStatus")?.payload).toMatchObject({
        note: null,
      });
    });
  });

  test("rejects changing a system status category before repository mutation", async () => {
    const repo = createRepo();
    const service = createAdoptionCoordinatorService({ repo });

    await expect(
      service.updateStatus({
        actorUserId: adminId,
        statusId,
        input: { category: "match" },
      }),
    ).rejects.toThrow("System status categories cannot be changed");

    expect(repo.calls.map((call) => call.name)).toEqual(["getStatus"]);
  });

  test("rejects changing a case to a non-case status before repository mutation", async () => {
    const repo = createRepo();
    const service = createAdoptionCoordinatorService({ repo });

    await expect(
      service.changeCaseStatus({
        actorUserId: adminId,
        caseId,
        input: { statusId: matchStatusId },
      }),
    ).rejects.toThrow("Invalid case status");

    expect(repo.calls.map((call) => call.name)).toEqual(["getStatus"]);
  });

  test("rejects inactive case statuses before repository mutation", async () => {
    const repo = createRepo({
      async getStatus(id) {
        repo.calls.push({ name: "getStatus", payload: id });
        return status({ id, isActive: false });
      },
    });
    const service = createAdoptionCoordinatorService({ repo });

    await expect(
      service.changeCaseStatus({
        actorUserId: adminId,
        caseId,
        input: { statusId },
      }),
    ).rejects.toThrow("Inactive case status");

    expect(repo.calls.map((call) => call.name)).toEqual(["getStatus"]);
  });

  test("rejects inactive match statuses before repository mutation", async () => {
    const repo = createRepo({
      async getStatus(id) {
        repo.calls.push({ name: "getStatus", payload: id });
        return status({ id, category: "match", key: "approved", isActive: false });
      },
    });
    const service = createAdoptionCoordinatorService({ repo });

    await expect(
      service.createMatch({
        actorUserId: adminId,
        caseId,
        input: { animalId, statusId: matchStatusId },
      }),
    ).rejects.toThrow("Inactive match status");

    expect(repo.calls.map((call) => call.name)).toEqual(["getStatus"]);
  });

  test("createMatch writes an audit log entry after persisting", async () => {
    const { service, calls } = setup();

    const result = await service.createMatch({
      actorUserId: adminId,
      caseId,
      input: { animalId, statusId: matchStatusId },
    });

    expect(result).toEqual({ id: "match-1" });
    expect(calls.map((call) => call.name)).toEqual(["getStatus", "createMatch", "insertAuditLog"]);
    expect(calls).toContainEqual({
      name: "insertAuditLog",
      payload: expect.objectContaining({
        actor_user_id: adminId,
        action: "animal_match.create",
        entity: "animal_match",
        entity_id: "match-1",
        detail: expect.objectContaining({
          adoptionCaseId: caseId,
          animalId,
          statusId: matchStatusId,
          isApproved: true,
        }),
      }),
    });
  });

  test("createFollowup coerces non-object request bodies before delegating", async () => {
    const { service } = setup();

    // The public route forwards the raw JSON body, which can be null, an array,
    // a string, or a number. None of these may be spread blindly into the task
    // input; they must be treated as empty and rejected by the task schema.
    for (const body of [null, ["title"], "oops", 7] as unknown[]) {
      await expect(
        service.createFollowup({ actorUserId: adminId, caseId, input: body }),
      ).rejects.toThrow();
    }
  });

  test("saveAssessment parses the structured fields and forwards the expected revision", async () => {
    const { service, calls } = setup();

    const result = await service.saveAssessment({
      actorUserId: adminId,
      caseId,
      input: {
        statusId: statusId,
        expectedRevision: 3,
        summary: "  Suitable home  ",
        homeEnvironment: "  Spacious  ",
        householdAgreement: "Agreed",
        petExperience: "Cared for cats",
        carePlan: "Daily care",
        note: "Proceed to home visit",
      },
    });

    expect(result.assessmentRevision).toBe(4);
    expect(calls.find((call) => call.name === "saveAssessment")?.payload).toMatchObject({
      actorUserId: adminId,
      caseId,
      statusId,
      expectedRevision: 3,
      summary: "Suitable home",
      note: "Proceed to home visit",
    });
  });

  test("saveAssessment refuses a blank summary or note before repository mutation", async () => {
    const { service, calls } = setup();
    const base = {
      statusId,
      expectedRevision: 0,
      summary: "Suitable",
      homeEnvironment: "",
      householdAgreement: "",
      petExperience: "",
      carePlan: "",
      note: "Proceed",
    };

    await expect(
      service.saveAssessment({
        actorUserId: adminId,
        caseId,
        input: { ...base, summary: "  " },
      }),
    ).rejects.toThrow();
    await expect(
      service.saveAssessment({
        actorUserId: adminId,
        caseId,
        input: { ...base, note: "" },
      }),
    ).rejects.toThrow();
    expect(calls.map((call) => call.name)).not.toContain("saveAssessment");
  });

  test("reviseMatch forwards the match id, status, revision and nullable notes", async () => {
    const { service, calls } = setup();

    const result = await service.reviseMatch({
      actorUserId: adminId,
      caseId,
      input: {
        matchId: "44444444-5555-4333-8444-555555555555",
        statusId: matchStatusId,
        expectedRevision: 2,
        notes: "  ",
      },
    });

    expect(result.revision).toBe(3);
    expect(calls.find((call) => call.name === "reviseMatch")?.payload).toMatchObject({
      actorUserId: adminId,
      caseId,
      matchId: "44444444-5555-4333-8444-555555555555",
      statusId: matchStatusId,
      expectedRevision: 2,
      notes: null,
    });
  });

  test("createFollowup delegates a valid body to createTask with the case id injected", async () => {
    const { service, calls } = setup();

    const result = await service.createFollowup({
      actorUserId: adminId,
      caseId,
      input: { title: "Home visit", statusId: followupStatusId },
    });

    expect(result).toEqual({ id: "followup-1" });
    const createTaskCall = calls.find((call) => call.name === "createTask");
    expect(createTaskCall?.payload).toEqual(
      expect.objectContaining({ adoptionCaseId: caseId, title: "Home visit" }),
    );
  });

  test("rejects inactive followup statuses before repository mutation", async () => {
    const repo = createRepo({
      async getStatus(id) {
        repo.calls.push({ name: "getStatus", payload: id });
        return status({ id, category: "followup", key: "scheduled", isActive: false });
      },
    });
    const service = createAdoptionCoordinatorService({ repo });

    await expect(
      service.createFollowup({
        actorUserId: adminId,
        caseId,
        input: { title: "Home visit", statusId: followupStatusId },
      }),
    ).rejects.toThrow("Inactive followup status");

    expect(repo.calls.map((call) => call.name)).toEqual(["getStatus"]);
  });

  test("rejects finalization with non-final-outcome statuses before repository mutation", async () => {
    const repo = createRepo({
      async getStatus(id) {
        repo.calls.push({ name: "getStatus", payload: id });
        return status({ id, category: "match", key: "approved" });
      },
    });
    const service = createAdoptionCoordinatorService({ repo });

    await expect(
      service.finalizeAdoption({
        actorUserId: adminId,
        caseId,
        input: {
          matchId,
          outcomeStatusId: finalOutcomeStatusId,
          caseNumber: "AC-2026-001",
          approvalDate: "2026-06-26",
        },
      }),
    ).rejects.toThrow("Invalid adoption outcome status");

    expect(repo.calls.map((call) => call.name)).toEqual(["getStatus"]);
  });

  test("rejects finalization with inactive final outcomes before repository mutation", async () => {
    const repo = createRepo({
      async getStatus(id) {
        repo.calls.push({ name: "getStatus", payload: id });
        return status({ id, category: "final_outcome", key: "adopted", isActive: false });
      },
    });
    const service = createAdoptionCoordinatorService({ repo });

    await expect(
      service.finalizeAdoption({
        actorUserId: adminId,
        caseId,
        input: {
          matchId,
          outcomeStatusId: finalOutcomeStatusId,
          caseNumber: "AC-2026-001",
          approvalDate: "2026-06-26",
        },
      }),
    ).rejects.toThrow("Inactive adoption outcome status");

    expect(repo.calls.map((call) => call.name)).toEqual(["getStatus"]);
  });

  test("rejects finalization with non-final final outcomes before repository mutation", async () => {
    const repo = createRepo({
      async getStatus(id) {
        repo.calls.push({ name: "getStatus", payload: id });
        return status({ id, category: "final_outcome", key: "adopted", isFinal: false });
      },
    });
    const service = createAdoptionCoordinatorService({ repo });

    await expect(
      service.finalizeAdoption({
        actorUserId: adminId,
        caseId,
        input: {
          matchId,
          outcomeStatusId: finalOutcomeStatusId,
          caseNumber: "AC-2026-001",
          approvalDate: "2026-06-26",
        },
      }),
    ).rejects.toThrow("Invalid adoption outcome status");

    expect(repo.calls.map((call) => call.name)).toEqual(["getStatus"]);
  });

  test("rejects finalization with non-adopted final outcomes before repository mutation", async () => {
    const repo = createRepo({
      async getStatus(id) {
        repo.calls.push({ name: "getStatus", payload: id });
        return status({ id, category: "final_outcome", key: "withdrawn", isFinal: true });
      },
    });
    const service = createAdoptionCoordinatorService({ repo });

    await expect(
      service.finalizeAdoption({
        actorUserId: adminId,
        caseId,
        input: {
          matchId,
          outcomeStatusId: finalOutcomeStatusId,
          caseNumber: "AC-2026-001",
          approvalDate: "2026-06-26",
        },
      }),
    ).rejects.toThrow("Invalid successful adoption outcome status");

    expect(repo.calls.map((call) => call.name)).toEqual(["getStatus"]);
  });

  test("creates a coordinator task linked to case adopter and animal and audits it", async () => {
    const repo = createRepo();
    const service = createAdoptionCoordinatorService({
      repo,
      now: () => new Date("2026-06-27T10:00:00.000Z"),
    });

    await service.createTask({
      actorUserId: adminId,
      input: {
        title: "Post-adoption call",
        statusId: followupStatusId,
        adoptionCaseId: caseId,
        adopterProfileId,
        animalId,
        priority: "high",
        dueAt: "2026-06-28T10:00:00.000Z",
        contactChannel: "phone",
      },
    });

    expect(repo.calls.map((call) => call.name)).toEqual([
      "getStatus",
      "createTask",
      "insertAuditLog",
    ]);
    expect(repo.calls[1].payload).toMatchObject({
      title: "Post-adoption call",
      adoptionCaseId: caseId,
      adopterProfileId,
      animalId,
      priority: "high",
      createdBy: adminId,
    });
    expect(repo.calls[2].payload).toMatchObject({
      action: "coordinator_task.create",
      entity: "adoption_followup",
      actor_user_id: adminId,
    });
  });

  test("rejects coordinator tasks without linked entities before repository mutation", async () => {
    const repo = createRepo();
    const service = createAdoptionCoordinatorService({ repo });

    await expect(
      service.createTask({
        actorUserId: adminId,
        input: { title: "Unlinked", statusId: followupStatusId },
      }),
    ).rejects.toThrow();

    expect(repo.calls).toEqual([]);
  });

  test("rejects completed task status without completion details before repository mutation", async () => {
    const repo = createRepo({
      async getStatus(id) {
        repo.calls.push({ name: "getStatus", payload: id });
        return status({
          id,
          category: "followup",
          key: "completed",
          isFinal: true,
          isClosing: true,
        });
      },
    });
    const service = createAdoptionCoordinatorService({ repo });

    await expect(
      service.createTask({
        actorUserId: adminId,
        input: {
          title: "Complete home visit",
          statusId: followupStatusId,
          adoptionCaseId: caseId,
        },
      }),
    ).rejects.toThrow("Completed tasks require a completed date");

    expect(repo.calls.map((call) => call.name)).toEqual(["getStatus"]);
  });

  test("updates coordinator task and audits complete action", async () => {
    const repo = createRepo({
      async getTask(id) {
        repo.calls.push({ name: "getTask", payload: id });
        return task();
      },
      async getStatus(id) {
        repo.calls.push({ name: "getStatus", payload: id });
        return status({
          id,
          category: "followup",
          key: "completed",
          isFinal: true,
          isClosing: true,
        });
      },
      async updateTask(input) {
        repo.calls.push({ name: "updateTask", payload: input });
        return { id: "followup-1" };
      },
    });
    const service = createAdoptionCoordinatorService({
      repo,
      now: () => new Date("2026-06-27T10:00:00.000Z"),
    });

    await service.updateTask({
      actorUserId: adminId,
      taskId: "followup-1",
      input: {
        statusId: followupStatusId,
        completedAt: "2026-06-27T09:30:00.000Z",
        outcome: "Visit completed",
      },
    });

    expect(repo.calls.map((call) => call.name)).toEqual([
      "getTask",
      "getStatus",
      "updateTask",
      "insertAuditLog",
    ]);
    expect(repo.calls[3].payload).toMatchObject({
      action: "coordinator_task.complete",
      entity: "adoption_followup",
      entity_id: "followup-1",
    });
  });

  test("rejects task updates that remove the last linked entity before repository mutation", async () => {
    const repo = createRepo({
      async getTask(id) {
        repo.calls.push({ name: "getTask", payload: id });
        return task({
          adoptionCase: {
            id: caseId,
            applicantName: "Ada",
            animalType: "cat",
          },
          adopterProfile: null,
          animal: null,
        });
      },
    });
    const service = createAdoptionCoordinatorService({ repo });

    await expect(
      service.updateTask({
        actorUserId: adminId,
        taskId: "followup-1",
        input: { adoptionCaseId: null },
      }),
    ).rejects.toThrow("Invalid coordinator task links");

    expect(repo.calls.map((call) => call.name)).toEqual(["getTask"]);
  });

  test("rejects task updates that invalidate existing completed task details before mutation", async () => {
    const repo = createRepo({
      async getTask(id) {
        repo.calls.push({ name: "getTask", payload: id });
        return task({
          status: status({
            id: followupStatusId,
            category: "followup",
            key: "completed",
            isFinal: true,
            isClosing: true,
          }),
          completedAt: "2026-06-27T09:30:00.000Z",
          outcome: "Visit completed",
        });
      },
    });
    const service = createAdoptionCoordinatorService({ repo });

    await expect(
      service.updateTask({
        actorUserId: adminId,
        taskId: "followup-1",
        input: { completedAt: null },
      }),
    ).rejects.toThrow("Completed tasks require a completed date");

    expect(repo.calls.map((call) => call.name)).toEqual(["getTask"]);
  });

  describe("BUG-35: completed_at follows the task status", () => {
    const cancelledStatus = status({
      id: followupStatusId,
      category: "followup",
      key: "cancelled",
      isFinal: true,
      isClosing: true,
    });
    const openStatus = status({ id: followupStatusId, category: "followup", key: "open" });
    const clock = () => new Date("2026-06-27T10:00:00.000Z");

    function payloadOf(repo: ReturnType<typeof createRepo>, name: string) {
      return repo.calls.find((call) => call.name === name)?.payload as Record<string, unknown>;
    }

    test("BUG-35: cancelling an open task stamps completedAt so it leaves the open lists", async () => {
      const repo = createRepo({
        async getTask(id) {
          repo.calls.push({ name: "getTask", payload: id });
          return task({ dueAt: "2026-06-20T10:00:00.000Z" });
        },
        async getStatus(id) {
          repo.calls.push({ name: "getStatus", payload: id });
          return cancelledStatus;
        },
      });
      const service = createAdoptionCoordinatorService({ repo, now: clock });

      await service.updateTask({
        actorUserId: adminId,
        taskId: "followup-1",
        input: { statusId: followupStatusId, outcome: "Adopter moved away" },
      });

      expect(payloadOf(repo, "updateTask").completedAt).toBe("2026-06-27T10:00:00.000Z");
    });

    test("BUG-35: reopening a completed task clears completedAt", async () => {
      const repo = createRepo({
        async getTask(id) {
          repo.calls.push({ name: "getTask", payload: id });
          return task({
            status: status({
              id: followupStatusId,
              category: "followup",
              key: "completed",
              isFinal: true,
              isClosing: true,
            }),
            completedAt: "2026-06-26T09:30:00.000Z",
            outcome: "Visit completed",
          });
        },
        async getStatus(id) {
          repo.calls.push({ name: "getStatus", payload: id });
          return openStatus;
        },
      });
      const service = createAdoptionCoordinatorService({ repo, now: clock });

      await service.updateTask({
        actorUserId: adminId,
        taskId: "followup-1",
        // The task panel sends the form's old completed date back unchanged.
        input: { statusId: followupStatusId, completedAt: "2026-06-26T09:30:00.000Z" },
      });

      expect(payloadOf(repo, "updateTask").completedAt).toBeNull();
    });

    test("BUG-35: a closing status keeps an explicit completed date", async () => {
      const repo = createRepo({
        async getTask(id) {
          repo.calls.push({ name: "getTask", payload: id });
          return task();
        },
        async getStatus(id) {
          repo.calls.push({ name: "getStatus", payload: id });
          return cancelledStatus;
        },
      });
      const service = createAdoptionCoordinatorService({ repo, now: clock });

      await service.updateTask({
        actorUserId: adminId,
        taskId: "followup-1",
        input: {
          statusId: followupStatusId,
          completedAt: "2026-06-25T08:00:00.000Z",
          remarks: "Called off",
        },
      });

      expect(payloadOf(repo, "updateTask").completedAt).toBe("2026-06-25T08:00:00.000Z");
    });

    test("BUG-35: creating a cancelled task stamps completedAt; an open one drops it", async () => {
      let current = cancelledStatus;
      const repo = createRepo({
        async getStatus(id) {
          repo.calls.push({ name: "getStatus", payload: id });
          return current;
        },
      });
      const service = createAdoptionCoordinatorService({ repo, now: clock });
      const base = { title: "Home visit", statusId: followupStatusId, adoptionCaseId: caseId };

      await service.createTask({ actorUserId: adminId, input: { ...base, remarks: "No need" } });
      expect(payloadOf(repo, "createTask").completedAt).toBe("2026-06-27T10:00:00.000Z");

      repo.calls.length = 0;
      current = openStatus;
      await service.createTask({
        actorUserId: adminId,
        input: { ...base, completedAt: "2026-06-25T08:00:00.000Z" },
      });
      // Absent here; the repository inserts it as completed_at = null.
      expect(payloadOf(repo, "createTask").completedAt).toBeUndefined();
    });
  });
});

test("OPS-02: rejects changing a system status's semantic flags before repository mutation", async () => {
  const repo = createRepo();
  const service = createAdoptionCoordinatorService({ repo });

  for (const input of [{ isActive: false }, { isClosing: true }, { isFinal: true }]) {
    await expect(service.updateStatus({ actorUserId: adminId, statusId, input })).rejects.toThrow(
      "System status flags cannot be changed",
    );
  }

  // One stored-status read per attempt; the repository mutation never runs.
  expect(repo.calls.map((call) => call.name)).toEqual(["getStatus", "getStatus", "getStatus"]);
});

test("OPS-02: relabelling a system status is still allowed", async () => {
  const repo = createRepo();
  const service = createAdoptionCoordinatorService({ repo });

  const updated = await service.updateStatus({
    actorUserId: adminId,
    statusId,
    input: { labelEn: "New application" },
  });

  expect(updated.labelEn).toBe("New application");
  expect(repo.calls.map((call) => call.name)).toEqual([
    "getStatus",
    "updateStatus",
    "insertAuditLog",
  ]);
});
