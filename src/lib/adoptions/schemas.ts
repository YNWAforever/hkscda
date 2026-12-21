import { z } from "zod";

import { requiredReasonSchema } from "../admin/requiredReason";

export const statusCategories = [
  "adoption_case",
  "animal_lifecycle",
  "match",
  "followup",
  "final_outcome",
] as const;

const optionalTrimmed = z
  .string()
  .trim()
  .transform((value) => (value ? value : undefined))
  .optional();

const nullableOptionalTrimmed = optionalTrimmed.nullable().optional();

const monthSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/);

const booleanSearch = z.preprocess((value) => {
  if (value === true || value === 1) return true;
  if (value === false || value === 0 || value === undefined || value === "") return false;

  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") return true;
    if (normalized === "false" || normalized === "0" || normalized === "") return false;
  }

  return false;
}, z.boolean());

const defaultTaskType = z
  .string()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim();
    return trimmed ? trimmed : "followup";
  });

const statusFields = {
  category: z.enum(statusCategories),
  key: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_]*$/),
  labelZh: z.string().trim().min(1),
  labelEn: z.string().trim().min(1),
  sortOrder: z.coerce.number().int().min(0),
  color: z.string().trim().min(1),
  isActive: z.boolean(),
  isClosing: z.boolean(),
  isFinal: z.boolean(),
} as const;

export const statusInputSchema = z.object({
  ...statusFields,
  sortOrder: statusFields.sortOrder.default(0),
  color: statusFields.color.default("slate"),
  isActive: statusFields.isActive.default(true),
  isClosing: statusFields.isClosing.default(false),
  isFinal: statusFields.isFinal.default(false),
});

/**
 * A PATCH body: every field optional and none applies its own default. zod 4 keeps an inner
 * default when a field is made optional (`.partial()`), so a PATCH that changed only a label
 * would also write the default sort order and switches.
 */
export const statusUpdateSchema = z.object({
  category: statusFields.category.optional(),
  key: statusFields.key.optional(),
  labelZh: statusFields.labelZh.optional(),
  labelEn: statusFields.labelEn.optional(),
  sortOrder: statusFields.sortOrder.optional(),
  color: statusFields.color.optional(),
  isActive: statusFields.isActive.optional(),
  isClosing: statusFields.isClosing.optional(),
  isFinal: statusFields.isFinal.optional(),
  delete: z.boolean().optional(),
});

/** The body of a status DELETE: the reason staff gave, trimmed, 1 to 500 characters. */
export const statusDeleteSchema = z.object({ reason: requiredReasonSchema });

/**
 * The shortest manual-intake identity search (BUG-37). An empty or very short query listed the
 * whole supporter directory; search_manual_case_identity applies the same minimum.
 */
export const MANUAL_IDENTITY_SEARCH_MIN_LENGTH = 3;

export const manualCaseIdentitySearchSchema = z.object({
  q: z.string().trim().min(MANUAL_IDENTITY_SEARCH_MIN_LENGTH),
  page: z.coerce.number().int().min(1).catch(1),
  pageSize: z.coerce.number().int().min(1).max(25).catch(10),
});

export const caseSearchSchema = z
  .object({
    q: optionalTrimmed,
    owner: z.enum(["unassigned", "mine", "user"]).optional(),
    ownerUser: z.string().uuid().optional(),
    overdue: booleanSearch.optional(),
    statusId: z.string().uuid().optional(),
    animalType: optionalTrimmed,
    openOnly: booleanSearch.default(false),
    page: z.coerce.number().int().min(1).catch(1),
    pageSize: z.coerce.number().int().min(1).max(100).catch(25),
  })
  .superRefine((value, ctx) => {
    if (value.owner === "user" && !value.ownerUser) {
      ctx.addIssue({
        code: "custom",
        path: ["ownerUser"],
        message: "An owner is required for the owner filter",
      });
    }
  });

export const adopterSearchSchema = z.object({
  q: optionalTrimmed,
  blacklisted: z.enum(["all", "yes", "no"]).catch("all"),
  hasOpenCases: booleanSearch.default(false),
  hasOpenTasks: booleanSearch.default(false),
  page: z.coerce.number().int().min(1).catch(1),
  pageSize: z.coerce.number().int().min(1).max(100).catch(25),
});

// Ids the repository passes to `.in("id", …)` / `.eq("current_position_id", …)` on uuid
// columns: a malformed value must fail here (ZodError → 400), not reach PostgREST as a
// uuid cast error that surfaces as a 500.
const optionalUuidSearch = optionalTrimmed.pipe(z.string().uuid().optional());

export const animalPipelineSearchSchema = z.object({
  q: optionalTrimmed,
  animalId: optionalUuidSearch,
  status: z.enum(["all", "available", "fostered", "adopted"]).catch("all"),
  type: z.enum(["all", "cat", "dog", "sponsor"]).catch("all"),
  adoptable: z.enum(["all", "adoptable", "not_adoptable"]).catch("all"),
  supportPool: z.enum(["all", "inside", "outside"]).catch("all"),
  positionId: optionalTrimmed
    .transform((value) => value ?? "all")
    .pipe(z.union([z.literal("all"), z.literal("none"), z.string().uuid()])),
  page: z.coerce.number().int().min(1).catch(1),
  pageSize: z.coerce.number().int().min(1).max(100).catch(25),
});

export const coordinatorExportKindSchema = z.enum([
  "cases",
  "adopters",
  "successful-adoptions",
  "animals",
  "tasks",
]);

export const coordinatorReportHistorySearchSchema = z.object({
  month: monthSchema,
  kind: coordinatorExportKindSchema.optional(),
  actor: optionalTrimmed,
  page: z.coerce.number().int().min(1).catch(1),
  pageSize: z.coerce.number().int().min(1).max(100).catch(25),
});

export const coordinatorMonthlySummarySearchSchema = z.object({
  month: monthSchema,
});

export const coordinatorExportRegenerateSchema = z.object({
  auditLogId: z.string().uuid(),
});

export const statusTransitionSchema = z.object({
  statusId: z.string().uuid(),
  note: optionalTrimmed,
});

export const matchInputSchema = z.object({
  animalId: z.string().uuid(),
  statusId: z.string().uuid(),
  notes: optionalTrimmed,
});

const assessmentOptionalText = z
  .string()
  .trim()
  .max(2000)
  .optional()
  .transform((value) => value ?? "");

export const caseAssessmentSchema = z.object({
  statusId: z.string().uuid(),
  expectedRevision: z.coerce.number().int().min(0),
  summary: z.string().trim().min(1).max(4000),
  homeEnvironment: assessmentOptionalText,
  householdAgreement: assessmentOptionalText,
  petExperience: assessmentOptionalText,
  carePlan: assessmentOptionalText,
  note: z.string().trim().min(1).max(4000),
});

export const matchRevisionSchema = z.object({
  matchId: z.string().uuid(),
  statusId: z.string().uuid(),
  expectedRevision: z.coerce.number().int().min(0),
  notes: z.string().trim().max(2000).nullable().optional(),
});

const linkedTaskEntitySchema = z
  .object({
    adoptionCaseId: z.string().uuid().optional(),
    adopterProfileId: z.string().uuid().optional(),
    animalId: z.string().uuid().optional(),
  })
  .refine(
    (value) => Boolean(value.adoptionCaseId || value.adopterProfileId || value.animalId),
    "At least one task link is required",
  );

export const taskPrioritySchema = z.enum(["low", "normal", "high", "urgent"]);
export const taskContactChannelSchema = z.enum([
  "phone",
  "whatsapp",
  "email",
  "in_person",
  "internal",
]);

const manualAdopterProfileSchema = z.object({
  nameEnglish: nullableOptionalTrimmed,
  nameChinese: nullableOptionalTrimmed,
  address: nullableOptionalTrimmed,
  householdSize: nullableOptionalTrimmed,
});

export const manualCaseIdentitySchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("existing_adopter"),
      adopterProfileId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("existing_supporter"),
      supporterId: z.string().uuid(),
      adopterProfile: manualAdopterProfileSchema.default({}),
    })
    .strict(),
  z
    .object({
      kind: z.literal("new_supporter"),
      supporter: z
        .object({
          name: z.string().trim().min(1),
          phone: z.string().trim().min(1),
          email: optionalTrimmed,
          language: z.enum(["zh-HK", "en"]).default("zh-HK"),
        })
        .strict(),
      adopterProfile: manualAdopterProfileSchema.default({}),
    })
    .strict(),
]);

export const manualCaseInitialTaskSchema = z.object({
  statusId: z.string().uuid(),
  title: z.string().trim().min(1),
  taskType: defaultTaskType,
  priority: taskPrioritySchema.default("normal"),
  dueAt: z.string().datetime().optional(),
  assignedTo: optionalTrimmed,
  volunteer: optionalTrimmed,
  contactChannel: taskContactChannelSchema.optional(),
  remarks: optionalTrimmed,
});

export const manualCaseIntakeSchema = z.object({
  identity: manualCaseIdentitySchema,
  case: z.object({
    initialStatusId: z.string().uuid(),
    requestedAnimalId: z.string().uuid().optional(),
    animalType: optionalTrimmed.pipe(z.string().min(1)),
    applicantName: z.string().trim().min(1),
    applicantPhone: z.string().trim().min(1),
    applicantEmail: optionalTrimmed,
    applicantAddress: optionalTrimmed,
    housingType: optionalTrimmed,
    familySize: z.coerce.number().int().min(1).nullable().optional(),
    existingPets: optionalTrimmed,
    reason: optionalTrimmed,
    preferences: z.record(z.string(), z.unknown()).default({}),
  }),
  initialTask: manualCaseInitialTaskSchema.optional(),
});

const taskFieldsSchema = z.object({
  title: z.string().trim().min(1),
  statusId: z.string().uuid(),
  taskType: defaultTaskType,
  priority: taskPrioritySchema.default("normal"),
  dueAt: z.string().datetime().optional(),
  scheduledAt: z.string().datetime().optional(),
  completedAt: z.string().datetime().optional(),
  assignedTo: optionalTrimmed,
  volunteer: optionalTrimmed,
  contactChannel: taskContactChannelSchema.optional(),
  outcome: optionalTrimmed,
  nextStepAt: z.string().datetime().optional(),
  remarks: optionalTrimmed,
  hasWindowNet: z.boolean().optional(),
  environment: optionalTrimmed,
  score: optionalTrimmed,
});

export const taskListSearchSchema = z.object({
  q: optionalTrimmed,
  statusId: z.string().uuid().optional(),
  priority: taskPrioritySchema.optional(),
  taskType: optionalTrimmed,
  due: z.enum(["overdue", "today", "upcoming", "none", "all"]).catch("all"),
  adoptionCaseId: z.string().uuid().optional(),
  adopterProfileId: z.string().uuid().optional(),
  animalId: z.string().uuid().optional(),
  assignedTo: optionalTrimmed,
  openOnly: booleanSearch.default(false),
  page: z.coerce.number().int().min(1).catch(1),
  pageSize: z.coerce.number().int().min(1).max(100).catch(25),
});

export const coordinatorTaskInputSchema = linkedTaskEntitySchema.and(taskFieldsSchema);

export const coordinatorTaskUpdateSchema = z
  .object({
    title: z.string().trim().min(1).optional(),
    statusId: z.string().uuid().optional(),
    adoptionCaseId: z.string().uuid().nullable().optional(),
    adopterProfileId: z.string().uuid().nullable().optional(),
    animalId: z.string().uuid().nullable().optional(),
    taskType: optionalTrimmed,
    priority: taskPrioritySchema.optional(),
    dueAt: z.string().datetime().nullable().optional(),
    scheduledAt: z.string().datetime().nullable().optional(),
    completedAt: z.string().datetime().nullable().optional(),
    assignedTo: optionalTrimmed.nullable().optional(),
    volunteer: optionalTrimmed.nullable().optional(),
    contactChannel: taskContactChannelSchema.nullable().optional(),
    outcome: optionalTrimmed.nullable().optional(),
    nextStepAt: z.string().datetime().nullable().optional(),
    remarks: optionalTrimmed.nullable().optional(),
    hasWindowNet: z.boolean().nullable().optional(),
    environment: optionalTrimmed.nullable().optional(),
    score: optionalTrimmed.nullable().optional(),
  })
  .refine(
    (value) => Object.values(value).some((field) => field !== undefined),
    "Task update cannot be empty",
  );

/** Recording that an adopted animal came back (BUG-33). The reason is required. */
export const adoptionReturnSchema = z.object({
  reason: requiredReasonSchema,
  returnedAt: z.string().datetime({ offset: true }).nullable().optional(),
});

export const finalizeAdoptionSchema = z
  .object({
    matchId: z.string().uuid(),
    outcomeStatusId: z.string().uuid(),
    caseNumber: z.string().trim().min(1),
    adoptionFeeCents: z.number().int().min(0).nullable().optional(),
    approvalDate: z.string().date(),
    pickupDate: z.string().date().nullable().optional(),
  })
  // ISO dates compare correctly as strings: an animal is never collected before approval.
  .refine((value) => !value.pickupDate || value.pickupDate >= value.approvalDate, {
    message: "Pickup date cannot be before the approval date",
    path: ["pickupDate"],
  });
