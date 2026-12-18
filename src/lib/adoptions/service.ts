import { z } from "zod";
import { isRangeNotSatisfiable } from "../postgrestRange";

import { requiredReasonSchema } from "../admin/requiredReason";
import { buildCaseFromPublicApplication, type PublicApplicationInput } from "./caseFactory";
import { assertCanMutateStatus } from "./status";
import {
  buildCoordinatorAdopterCsv,
  buildCoordinatorAnimalCsv,
  buildCoordinatorCaseCsv,
  buildCoordinatorSuccessfulAdoptionCsv,
  buildCoordinatorTaskCsv,
} from "./csv";
import {
  adopterSearchSchema,
  animalPipelineSearchSchema,
  caseSearchSchema,
  coordinatorMonthlySummarySearchSchema,
  coordinatorExportKindSchema,
  coordinatorReportHistorySearchSchema,
  coordinatorTaskInputSchema,
  coordinatorTaskUpdateSchema,
  finalizeAdoptionSchema,
  caseAssessmentSchema,
  matchInputSchema,
  matchRevisionSchema,
  adoptionReturnSchema,
  manualCaseIdentitySearchSchema,
  manualCaseIntakeSchema,
  statusInputSchema,
  statusTransitionSchema,
  statusUpdateSchema,
  taskListSearchSchema,
} from "./schemas";
import { buildTaskAuditAction, isTaskFinalStatus, validateTaskCompletion } from "./tasks";
import type {
  AdoptionCaseDetail,
  AdoptionReturnResult,
  AdoptionCaseSummary,
  AdoptionIntakeItem,
  AdoptionIntakeLane,
  AdopterDetail,
  AdopterSummary,
  AnimalPipelineListResult,
  AnimalPipelineSearch,
  AnimalPositionRecord,
  ArrivalSourceRecord,
  CoordinatorAdopterExportRow,
  CoordinatorAnimalExportRow,
  CoordinatorExportAuditRow,
  CoordinatorCaseExportRow,
  CoordinatorExportResult,
  CoordinatorMonthlySummary,
  CoordinatorStatus,
  CoordinatorSuccessfulAdoptionExportRow,
  CoordinatorTask,
  CoordinatorTaskExportRow,
  ManualCaseIdentityCandidate,
  ManualCaseIntakeResult,
  MatchableAnimalOption,
} from "./types";

export type StatusInput = z.infer<typeof statusInputSchema>;
export type StatusUpdate = z.infer<typeof statusUpdateSchema>;
export type CaseSearch = z.infer<typeof caseSearchSchema> & { ownerUserId?: string };
export type AdopterSearch = z.infer<typeof adopterSearchSchema>;
export type MatchInput = z.infer<typeof matchInputSchema>;
export type FinalizeAdoptionInput = z.infer<typeof finalizeAdoptionSchema>;
export type TaskListSearch = z.infer<typeof taskListSearchSchema>;
export type CoordinatorTaskInput = z.infer<typeof coordinatorTaskInputSchema>;
export type CoordinatorTaskUpdate = z.infer<typeof coordinatorTaskUpdateSchema>;
export type ManualCaseIntakeInput = z.infer<typeof manualCaseIntakeSchema>;
export type CoordinatorReportHistorySearch = z.infer<typeof coordinatorReportHistorySearchSchema>;
export type CoordinatorMonthlySummarySearch = z.infer<typeof coordinatorMonthlySummarySearchSchema>;
export type CoordinatorExportPage = { page: number; pageSize: number };
export type CaseFromPublicApplicationInput = ReturnType<typeof buildCaseFromPublicApplication> & {
  publicApplicationId: string;
};

type ManualCaseRepositoryInput = ManualCaseIntakeInput & {
  actorUserId: string;
  case: ManualCaseIntakeInput["case"] & { source: "manual_intake" };
};

export type AuditLogInsert = {
  actor_user_id: string | null;
  action: string;
  entity: string;
  entity_id: string;
  timestamp?: string;
  detail: Record<string, unknown>;
};

export type AdoptionCoordinatorRepository = {
  usesAtomicAudit?: boolean;
  listStatuses(category?: string): Promise<CoordinatorStatus[]>;
  getStatus(id: string): Promise<CoordinatorStatus | null>;
  createStatus(input: StatusInput, actorUserId?: string | null): Promise<CoordinatorStatus>;
  updateStatus(
    id: string,
    input: StatusUpdate,
    actorUserId?: string | null,
  ): Promise<CoordinatorStatus>;
  deleteStatus(id: string, actorUserId: string | null | undefined, reason: string): Promise<void>;
  listAnimalPipeline(input: AnimalPipelineSearch): Promise<AnimalPipelineListResult>;
  listMatchableAnimals(): Promise<MatchableAnimalOption[]>;
  listAnimalPositions(): Promise<AnimalPositionRecord[]>;
  listArrivalSources(): Promise<ArrivalSourceRecord[]>;
  listCases(input: CaseSearch): Promise<{ cases: AdoptionCaseSummary[]; total: number }>;
  listIntakeItems(input: {
    lane?: AdoptionIntakeLane;
    openOnly: boolean;
    page: number;
    pageSize: number;
  }): Promise<{ items: AdoptionIntakeItem[]; total: number }>;
  listCaseExportRows(input: CaseSearch): Promise<CoordinatorCaseExportRow[]>;
  getCaseDetail(id: string): Promise<AdoptionCaseDetail | null>;
  listAdopters(input: AdopterSearch): Promise<{ adopters: AdopterSummary[]; total: number }>;
  listAdopterExportRows(input: AdopterSearch): Promise<CoordinatorAdopterExportRow[]>;
  getAdopterDetail(id: string): Promise<AdopterDetail | null>;
  createCaseFromPublicApplication(input: CaseFromPublicApplicationInput): Promise<{ id: string }>;
  listTasks(input: TaskListSearch): Promise<{ tasks: CoordinatorTask[]; total: number }>;
  listSuccessfulAdoptionExportRows(
    input: CoordinatorExportPage,
  ): Promise<CoordinatorSuccessfulAdoptionExportRow[]>;
  listAnimalExportRows(input: AnimalPipelineSearch): Promise<CoordinatorAnimalExportRow[]>;
  listTaskExportRows(input: TaskListSearch): Promise<CoordinatorTaskExportRow[]>;
  getTask(id: string): Promise<CoordinatorTask | null>;
  createTask(
    input: CoordinatorTaskInput & {
      createdBy: string;
    },
  ): Promise<{ id: string }>;
  updateTask(
    input: CoordinatorTaskUpdate & {
      taskId: string;
      updatedBy: string;
    },
  ): Promise<{ id: string }>;
  changeCaseStatus(input: {
    caseId: string;
    statusId: string;
    /**
     * The close time for a move to a closing status, else null. change_adoption_case_status
     * uses it only when the case was open: a case already in a closing status keeps its first
     * closed_at (20261125172000), and a reopen clears it.
     */
    closedAt: string | null;
    actorUserId: string;
    note: string | null;
  }): Promise<void>;
  insertAuditLog(input: AuditLogInsert): Promise<void>;
  createMatch(
    input: MatchInput & {
      adoptionCaseId: string;
      createdBy: string;
      isApproved: boolean;
    },
  ): Promise<{ id: string }>;
  finalizeAdoption(
    input: FinalizeAdoptionInput & {
      adoptionCaseId: string;
      approvedBy: string;
    },
  ): Promise<{ id: string }>;
};

export type CoordinatorOpsRepositoryMethods = {
  saveAssessment(
    input: CaseAssessmentInput & { caseId: string; actorUserId: string },
  ): Promise<AssessmentSaveResult>;
  reviseMatch(
    input: MatchRevisionInput & { caseId: string; actorUserId: string },
  ): Promise<MatchRevisionResult>;
  recordAdoptionReturn(input: {
    actorUserId: string;
    successfulAdoptionId: string;
    reason: string;
    returnedAt: string | null;
  }): Promise<AdoptionReturnResult>;
  searchManualCaseIdentity(input: {
    q: string;
    page: number;
    pageSize: number;
  }): Promise<{ candidates: ManualCaseIdentityCandidate[]; total: number }>;
  createManualCase(input: ManualCaseRepositoryInput): Promise<ManualCaseIntakeResult>;
  listCoordinatorExportHistory(
    input: CoordinatorReportHistorySearch,
  ): Promise<{ exports: CoordinatorExportAuditRow[]; total: number }>;
  getCoordinatorMonthlySummary(
    input: CoordinatorMonthlySummarySearch,
  ): Promise<CoordinatorMonthlySummary>;
  getCoordinatorExportAuditRow(id: string): Promise<CoordinatorExportAuditRow | null>;
};

export type CaseAssessmentInput = z.infer<typeof caseAssessmentSchema>;
export type MatchRevisionInput = z.infer<typeof matchRevisionSchema>;
export type AssessmentSaveResult = {
  id: string;
  statusId: string;
  assessmentRevision: number;
  assessment: Record<string, unknown>;
};
export type MatchRevisionResult = { id: string; revision: number; statusId: string };

type AdoptionCoordinatorServiceRepository = AdoptionCoordinatorRepository &
  Partial<CoordinatorOpsRepositoryMethods>;

type CreateAdoptionCoordinatorServiceArgs = {
  repo: AdoptionCoordinatorServiceRepository;
  now?: () => Date;
};

function timestamp(now: () => Date) {
  return now().toISOString();
}

const COORDINATOR_EXPORT_PAGE_SIZE = 1000;

function coordinatorExportPage(): CoordinatorExportPage {
  return { page: 1, pageSize: COORDINATOR_EXPORT_PAGE_SIZE };
}

/**
 * Every row a paged export read can return. PostgREST serves at most max_rows (1,000) per
 * request, so a single read silently cut the CSV at the newest 1,000 rows (BUG-21).
 */
async function readAllExportPages<Row>(readPage: (page: number) => Promise<Row[]>): Promise<Row[]> {
  const rows: Row[] = [];
  for (let page = 1; ; page += 1) {
    let batch: Row[];
    try {
      batch = await readPage(page);
    } catch (error) {
      // Reads with count: "exact" answer a page that starts past the last row with
      // PGRST103 instead of an empty list. After a full page that just means the rows
      // ran out at an exact multiple of the page size.
      if (page > 1 && isRangeNotSatisfiable(error)) return rows;
      throw error;
    }
    rows.push(...batch);
    if (batch.length < COORDINATOR_EXPORT_PAGE_SIZE) return rows;
  }
}

function requireCoordinatorOpsMethod<K extends keyof CoordinatorOpsRepositoryMethods>(
  repo: AdoptionCoordinatorServiceRepository,
  methodName: K,
): CoordinatorOpsRepositoryMethods[K] {
  const method = repo[methodName];
  if (typeof method !== "function") {
    throw new Error(`Coordinator ops repository method unavailable: ${methodName}`);
  }
  return method.bind(repo) as CoordinatorOpsRepositoryMethods[K];
}

function hasEffectiveTaskLink(current: CoordinatorTask, input: CoordinatorTaskUpdate) {
  const adoptionCaseId =
    input.adoptionCaseId !== undefined ? input.adoptionCaseId : current.adoptionCase?.id;
  const adopterProfileId =
    input.adopterProfileId !== undefined ? input.adopterProfileId : current.adopterProfile?.id;
  const animalId = input.animalId !== undefined ? input.animalId : current.animal?.id;

  return Boolean(adoptionCaseId || adopterProfileId || animalId);
}

function effectiveTaskCompletion(current: CoordinatorTask, input: CoordinatorTaskUpdate) {
  return {
    completedAt: input.completedAt !== undefined ? input.completedAt : current.completedAt,
    outcome: input.outcome !== undefined ? input.outcome : current.outcome,
    remarks: input.remarks !== undefined ? input.remarks : current.remarks,
  };
}

// Every open-task read filters on `completed_at is null`, so the date must follow the
// status (BUG-35): a closing status (completed, cancelled, …) keeps the given date or
// stamps now; an open status clears it, whatever the form sent back.
function derivedTaskCompletedAt(
  status: CoordinatorStatus,
  completedAt: string | null | undefined,
  now: () => Date,
) {
  if (!isTaskFinalStatus(status)) return null;
  return completedAt ?? timestamp(now);
}

export function createAdoptionCoordinatorService({
  repo,
  now = () => new Date(),
}: CreateAdoptionCoordinatorServiceArgs) {
  /**
   * The CSV for one export, without auditing it. exportCoordinatorCsv and
   * regenerateCoordinatorExport each write their own single audit row; regenerate used to
   * call exportCoordinatorCsv and so was recorded, and counted, twice (BUG-20).
   */
  async function buildCoordinatorExport(args: {
    kind: unknown;
    rawSearch: unknown;
    actorUserId: string | null;
  }) {
    const kind = coordinatorExportKindSchema.parse(args.kind);
    let csv = "";
    let rowCount = 0;
    let filters: Record<string, unknown> = {};

    if (kind === "cases") {
      const parsed = caseSearchSchema.parse(args.rawSearch);
      if (parsed.owner === "mine" && !args.actorUserId) throw new Error("Missing case owner");
      filters = { ...parsed, ...coordinatorExportPage() };
      const rows = await readAllExportPages((page) =>
        repo.listCaseExportRows({
          ...(filters as CaseSearch),
          page,
          ...(parsed.owner === "mine" && { ownerUserId: args.actorUserId! }),
        }),
      );
      csv = buildCoordinatorCaseCsv(rows);
      rowCount = rows.length;
    } else if (kind === "adopters") {
      const parsed = adopterSearchSchema.parse(args.rawSearch);
      filters = { ...parsed, ...coordinatorExportPage() };
      const rows = await readAllExportPages((page) =>
        repo.listAdopterExportRows({ ...(filters as AdopterSearch), page }),
      );
      csv = buildCoordinatorAdopterCsv(rows);
      rowCount = rows.length;
    } else if (kind === "successful-adoptions") {
      const page = coordinatorExportPage();
      filters = page;
      const rows = await readAllExportPages((pageNumber) =>
        repo.listSuccessfulAdoptionExportRows({ ...page, page: pageNumber }),
      );
      csv = buildCoordinatorSuccessfulAdoptionCsv(rows);
      rowCount = rows.length;
    } else if (kind === "animals") {
      const parsed = animalPipelineSearchSchema.parse(args.rawSearch);
      const page = { ...parsed, ...coordinatorExportPage() };
      filters = page;
      const rows = await readAllExportPages((pageNumber) =>
        repo.listAnimalExportRows({ ...page, page: pageNumber }),
      );
      csv = buildCoordinatorAnimalCsv(rows);
      rowCount = rows.length;
    } else {
      const parsed = taskListSearchSchema.parse(args.rawSearch);
      filters = { ...parsed, ...coordinatorExportPage() };
      const rows = await readAllExportPages((page) =>
        repo.listTaskExportRows({ ...(filters as TaskListSearch), page }),
      );
      csv = buildCoordinatorTaskCsv(rows);
      rowCount = rows.length;
    }

    return { kind, csv, rowCount, filters };
  }

  const service = {
    listStatuses(category?: string) {
      return repo.listStatuses(category);
    },

    getStatus(statusId: string) {
      return repo.getStatus(statusId);
    },

    searchManualCaseIdentity(rawSearch: unknown) {
      // BUG-37: a query is required (at least three characters), so the search cannot list
      // every supporter.
      const input = manualCaseIdentitySearchSchema.parse(rawSearch);
      const searchManualCaseIdentity = requireCoordinatorOpsMethod(
        repo,
        "searchManualCaseIdentity",
      );
      return searchManualCaseIdentity(input);
    },

    async createStatus(args: { actorUserId: string | null; input: unknown }) {
      const input = statusInputSchema.parse(args.input);
      const status = await repo.createStatus(input, args.actorUserId);
      if (repo.usesAtomicAudit) return status;
      await repo.insertAuditLog({
        actor_user_id: args.actorUserId,
        action: "coordinator_status.create",
        entity: "coordinator_status",
        entity_id: status.id,
        timestamp: timestamp(now),
        detail: { category: status.category, key: status.key },
      });
      return status;
    },

    async updateStatus(args: { actorUserId: string | null; statusId: string; input: unknown }) {
      const current = await repo.getStatus(args.statusId);
      if (!current) throw new Error("Status not found");

      const input = statusUpdateSchema.parse(args.input);
      assertCanMutateStatus(current, {
        nextKey: input.key,
        nextCategory: input.category,
        nextLabelZh: input.labelZh,
        nextLabelEn: input.labelEn,
        nextIsActive: input.isActive,
        nextIsClosing: input.isClosing,
        nextIsFinal: input.isFinal,
      });

      const status = await repo.updateStatus(args.statusId, input, args.actorUserId);
      if (repo.usesAtomicAudit) return status;
      await repo.insertAuditLog({
        actor_user_id: args.actorUserId,
        action: "coordinator_status.update",
        entity: "coordinator_status",
        entity_id: args.statusId,
        timestamp: timestamp(now),
        detail: input,
      });
      return status;
    },

    async deleteStatus(args: { actorUserId: string | null; statusId: string; reason: string }) {
      const reason = requiredReasonSchema.parse(args.reason);
      const current = await repo.getStatus(args.statusId);
      if (!current) throw new Error("Status not found");
      assertCanMutateStatus(current, { delete: true });

      await repo.deleteStatus(args.statusId, args.actorUserId, reason);
      if (repo.usesAtomicAudit) return;
      await repo.insertAuditLog({
        actor_user_id: args.actorUserId,
        action: "coordinator_status.delete",
        entity: "coordinator_status",
        entity_id: args.statusId,
        timestamp: timestamp(now),
        detail: { category: current.category, key: current.key, reason },
      });
    },

    listAnimalPipeline(rawSearch: unknown) {
      return repo.listAnimalPipeline(animalPipelineSearchSchema.parse(rawSearch));
    },

    listMatchableAnimals() {
      return repo.listMatchableAnimals();
    },

    listAnimalPositions() {
      return repo.listAnimalPositions();
    },

    listArrivalSources() {
      return repo.listArrivalSources();
    },

    listCases(rawSearch: unknown, actorUserId?: string) {
      const input = caseSearchSchema.parse(rawSearch);
      if (input.owner !== "mine") return repo.listCases(input);
      if (!actorUserId) throw new Error("Missing case owner");
      return repo.listCases({ ...input, ownerUserId: actorUserId });
    },

    listIntakeItems(rawSearch: unknown) {
      const input = z
        .object({
          lane: z
            .enum([
              "new_adoption_application",
              "visit_followup",
              "photos_to_review",
              "needs_followup",
            ])
            .optional(),
          openOnly: z
            .union([z.literal("true"), z.literal("false"), z.boolean()])
            .optional()
            .transform((value) =>
              value === undefined ? true : value === true || value === "true",
            ),
          page: z.coerce.number().int().min(1).catch(1),
          pageSize: z.coerce.number().int().min(1).max(100).catch(25),
        })
        .parse(rawSearch);
      return repo.listIntakeItems(input);
    },

    getCaseDetail(caseId: string) {
      return repo.getCaseDetail(caseId);
    },

    listAdopters(rawSearch: unknown) {
      return repo.listAdopters(adopterSearchSchema.parse(rawSearch));
    },

    getAdopterDetail(adopterProfileId: string) {
      return repo.getAdopterDetail(adopterProfileId);
    },

    async createManualCase(args: { actorUserId: string; input: unknown }) {
      const input = manualCaseIntakeSchema.parse(args.input);
      const status = await repo.getStatus(input.case.initialStatusId);
      if (!status || status.category !== "adoption_case") throw new Error("Invalid case status");
      if (!status.isActive) throw new Error("Inactive case status");
      // A case created closed would count as open with no closed_at or reason (BUG-41);
      // closing a case goes through changeCaseStatus, which requires the reason.
      if (status.isClosing) throw new Error("Closing case status not allowed at intake");

      if (input.initialTask) {
        const taskStatus = await repo.getStatus(input.initialTask.statusId);
        if (!taskStatus || taskStatus.category !== "followup") {
          throw new Error("Invalid followup status");
        }
        if (!taskStatus.isActive) throw new Error("Inactive followup status");
        validateTaskCompletion({
          status: taskStatus,
          completedAt: null,
          outcome: null,
          remarks: input.initialTask.remarks ?? null,
        });
      }

      const createManualCase = requireCoordinatorOpsMethod(repo, "createManualCase");
      return createManualCase({
        ...input,
        actorUserId: args.actorUserId,
        case: { ...input.case, source: "manual_intake" },
      });
    },

    listCoordinatorExportHistory(rawSearch: unknown) {
      const listCoordinatorExportHistory = requireCoordinatorOpsMethod(
        repo,
        "listCoordinatorExportHistory",
      );
      return listCoordinatorExportHistory(coordinatorReportHistorySearchSchema.parse(rawSearch));
    },

    getCoordinatorMonthlySummary(rawSearch: unknown) {
      const getCoordinatorMonthlySummary = requireCoordinatorOpsMethod(
        repo,
        "getCoordinatorMonthlySummary",
      );
      return getCoordinatorMonthlySummary(coordinatorMonthlySummarySearchSchema.parse(rawSearch));
    },

    listTasks(rawSearch: unknown) {
      return repo.listTasks(taskListSearchSchema.parse(rawSearch));
    },

    async exportCoordinatorCsv(args: {
      actorUserId: string | null;
      kind: unknown;
      rawSearch: unknown;
    }): Promise<CoordinatorExportResult> {
      const { kind, csv, rowCount, filters } = await buildCoordinatorExport(args);

      await repo.insertAuditLog({
        actor_user_id: args.actorUserId,
        action: `coordinator_export.${kind}`,
        entity: "coordinator_export",
        entity_id: kind,
        timestamp: timestamp(now),
        detail: { filters, rowCount },
      });

      return { csv, rowCount, filename: `coordinator-${kind}.csv` };
    },

    async regenerateCoordinatorExport(args: {
      actorUserId: string | null;
      auditLogId: string;
    }): Promise<CoordinatorExportResult> {
      const getCoordinatorExportAuditRow = requireCoordinatorOpsMethod(
        repo,
        "getCoordinatorExportAuditRow",
      );
      const audit = await getCoordinatorExportAuditRow(args.auditLogId);
      if (!audit) throw new Error("Export audit not found");

      const built = await buildCoordinatorExport({
        kind: audit.kind,
        rawSearch: audit.filters,
        actorUserId: args.actorUserId,
      });
      const result: CoordinatorExportResult = {
        csv: built.csv,
        rowCount: built.rowCount,
        filename: `coordinator-${built.kind}.csv`,
      };

      await repo.insertAuditLog({
        actor_user_id: args.actorUserId,
        action: "coordinator_export.regenerate",
        entity: "coordinator_export",
        entity_id: args.auditLogId,
        timestamp: timestamp(now),
        detail: {
          kind: audit.kind,
          filters: audit.filters,
          rowCount: result.rowCount,
          sourceAuditLogId: args.auditLogId,
          sourceRoute: `/api/admin/adoptions/reports/exports/${args.auditLogId}/download`,
        },
      });

      return result;
    },

    getTask(taskId: string) {
      return repo.getTask(taskId);
    },

    createCaseFromPublicApplication(args: {
      publicApplicationId: string;
      input: PublicApplicationInput;
    }) {
      return repo.createCaseFromPublicApplication({
        ...buildCaseFromPublicApplication({
          ...args.input,
          id: args.publicApplicationId,
        }),
        publicApplicationId: args.publicApplicationId,
      });
    },

    async createTask(args: { actorUserId: string; input: unknown }) {
      const input = coordinatorTaskInputSchema.parse(args.input);
      const status = await repo.getStatus(input.statusId);
      if (!status || status.category !== "followup") throw new Error("Invalid followup status");
      if (!status.isActive) throw new Error("Inactive followup status");

      validateTaskCompletion({
        status,
        completedAt: input.completedAt ?? null,
        outcome: input.outcome ?? null,
        remarks: input.remarks ?? null,
      });

      const task = await repo.createTask({
        ...input,
        // The repository writes an absent date as null.
        completedAt: derivedTaskCompletedAt(status, input.completedAt, now) ?? undefined,
        createdBy: args.actorUserId,
      });

      if (!repo.usesAtomicAudit)
        await repo.insertAuditLog({
          actor_user_id: args.actorUserId,
          action: buildTaskAuditAction({ created: true, status }),
          entity: "adoption_followup",
          entity_id: task.id,
          timestamp: timestamp(now),
          detail: {
            adoptionCaseId: input.adoptionCaseId ?? null,
            adopterProfileId: input.adopterProfileId ?? null,
            animalId: input.animalId ?? null,
            statusId: input.statusId,
            priority: input.priority,
            dueAt: input.dueAt ?? null,
          },
        });

      return task;
    },

    async updateTask(args: { actorUserId: string; taskId: string; input: unknown }) {
      const input = coordinatorTaskUpdateSchema.parse(args.input);
      const current = await repo.getTask(args.taskId);
      if (!current) throw new Error("Task not found");

      let statusForAudit: CoordinatorStatus | null = null;
      let effectiveStatus = current.status;
      if (input.statusId) {
        statusForAudit = await repo.getStatus(input.statusId);
        if (!statusForAudit || statusForAudit.category !== "followup") {
          throw new Error("Invalid followup status");
        }
        if (!statusForAudit.isActive) throw new Error("Inactive followup status");
        effectiveStatus = statusForAudit;
      }

      if (!hasEffectiveTaskLink(current, input)) {
        throw new Error("Invalid coordinator task links");
      }

      const completion = effectiveTaskCompletion(current, input);
      validateTaskCompletion({ status: effectiveStatus, ...completion });

      // Only a status or date change re-derives the date; other edits leave it alone.
      const completedAt =
        input.statusId !== undefined || input.completedAt !== undefined
          ? derivedTaskCompletedAt(effectiveStatus, completion.completedAt, now)
          : undefined;

      const task = await repo.updateTask({
        ...input,
        ...(completedAt !== undefined && { completedAt }),
        taskId: args.taskId,
        updatedBy: args.actorUserId,
      });

      if (!repo.usesAtomicAudit)
        await repo.insertAuditLog({
          actor_user_id: args.actorUserId,
          action: statusForAudit
            ? buildTaskAuditAction({ created: false, status: statusForAudit })
            : "coordinator_task.update",
          entity: "adoption_followup",
          entity_id: task.id,
          timestamp: timestamp(now),
          detail: input,
        });

      return task;
    },

    async changeCaseStatus(args: { actorUserId: string; caseId: string; input: unknown }) {
      const input = statusTransitionSchema.parse(args.input);
      const status = await repo.getStatus(input.statusId);
      if (!status || status.category !== "adoption_case") throw new Error("Invalid case status");
      if (!status.isActive) throw new Error("Inactive case status");

      // Closing or rejecting a case ends it, so the reason is required and travels as the note.
      let note = input.note ?? null;
      if (status.isClosing) {
        const reason = requiredReasonSchema.safeParse(input.note ?? "");
        if (!reason.success) throw new Error("reason_required");
        note = reason.data;
      }

      await repo.changeCaseStatus({
        caseId: args.caseId,
        statusId: input.statusId,
        closedAt: status.isClosing ? timestamp(now) : null,
        actorUserId: args.actorUserId,
        note,
      });
    },

    async createMatch(args: { actorUserId: string; caseId: string; input: unknown }) {
      const input = matchInputSchema.parse(args.input);
      const status = await repo.getStatus(input.statusId);
      if (!status || status.category !== "match") throw new Error("Invalid match status");
      if (!status.isActive) throw new Error("Inactive match status");

      const match = await repo.createMatch({
        ...input,
        adoptionCaseId: args.caseId,
        createdBy: args.actorUserId,
        isApproved: status.key === "approved",
      });
      if (!repo.usesAtomicAudit)
        await repo.insertAuditLog({
          actor_user_id: args.actorUserId,
          action: "animal_match.create",
          entity: "animal_match",
          entity_id: match.id,
          timestamp: timestamp(now),
          detail: {
            adoptionCaseId: args.caseId,
            animalId: input.animalId,
            statusId: input.statusId,
            isApproved: status.key === "approved",
          },
        });
      return match;
    },

    async saveAssessment(args: { actorUserId: string; caseId: string; input: unknown }) {
      const input = caseAssessmentSchema.parse(args.input);
      const saveAssessment = requireCoordinatorOpsMethod(repo, "saveAssessment");
      return saveAssessment({
        actorUserId: args.actorUserId,
        caseId: args.caseId,
        statusId: input.statusId,
        expectedRevision: input.expectedRevision,
        note: input.note,
        summary: input.summary,
        homeEnvironment: input.homeEnvironment,
        householdAgreement: input.householdAgreement,
        petExperience: input.petExperience,
        carePlan: input.carePlan,
      });
    },

    async reviseMatch(args: { actorUserId: string; caseId: string; input: unknown }) {
      const input = matchRevisionSchema.parse(args.input);
      const reviseMatch = requireCoordinatorOpsMethod(repo, "reviseMatch");
      return reviseMatch({
        actorUserId: args.actorUserId,
        caseId: args.caseId,
        matchId: input.matchId,
        statusId: input.statusId,
        expectedRevision: input.expectedRevision,
        notes: input.notes ? input.notes : null,
      });
    },

    async createFollowup(args: { actorUserId: string; caseId: string; input: unknown }) {
      // The route hands us the raw JSON body, which can legally be null, an
      // array, or a primitive. Spreading those would throw or corrupt the
      // input, so coerce to a plain object before delegating; createTask's
      // schema parse rejects anything actually invalid.
      const body =
        typeof args.input === "object" && args.input !== null && !Array.isArray(args.input)
          ? (args.input as Record<string, unknown>)
          : {};
      return service.createTask({
        actorUserId: args.actorUserId,
        input: {
          ...body,
          adoptionCaseId: args.caseId,
        },
      });
    },

    /**
     * Records that an adopted animal came back (BUG-33). The RPC frees the animal and audits the
     * return in one transaction; a blank or missing reason is refused here first.
     */
    async recordAdoptionReturn(args: {
      actorUserId: string;
      successfulAdoptionId: string;
      input: unknown;
    }): Promise<AdoptionReturnResult> {
      const parsed = adoptionReturnSchema.safeParse(args.input);
      if (!parsed.success) {
        const reasonInvalid = parsed.error.issues.some((issue) => issue.path[0] === "reason");
        if (reasonInvalid) throw new Error("reason_required");
        throw parsed.error;
      }
      const recordAdoptionReturn = requireCoordinatorOpsMethod(repo, "recordAdoptionReturn");
      return recordAdoptionReturn({
        actorUserId: args.actorUserId,
        successfulAdoptionId: args.successfulAdoptionId,
        reason: parsed.data.reason,
        returnedAt: parsed.data.returnedAt ?? null,
      });
    },

    async finalizeAdoption(args: { actorUserId: string; caseId: string; input: unknown }) {
      const input = finalizeAdoptionSchema.parse(args.input);
      const status = await repo.getStatus(input.outcomeStatusId);
      if (!status || status.category !== "final_outcome") {
        throw new Error("Invalid adoption outcome status");
      }
      if (!status.isActive) throw new Error("Inactive adoption outcome status");
      if (!status.isFinal) throw new Error("Invalid adoption outcome status");
      if (status.key !== "adopted") {
        throw new Error("Invalid successful adoption outcome status");
      }

      return repo.finalizeAdoption({
        ...input,
        adoptionCaseId: args.caseId,
        approvedBy: args.actorUserId,
      });
    },
  };

  return service;
}
