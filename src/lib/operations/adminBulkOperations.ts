export const ADMIN_BULK_OPERATION_KINDS = [
  "crm_tag",
  "crm_assignment",
  "volunteer_review",
  "adoption_assignment",
  "animal_review",
  "cms_review",
  "sponsorship_followup",
  "finance_bank_match",
] as const;

export type AdminBulkOperationKind = (typeof ADMIN_BULK_OPERATION_KINDS)[number];

export const UNDOABLE_ADMIN_BULK_OPERATION_KINDS = [
  "crm_tag",
  "crm_assignment",
  "volunteer_review",
  "adoption_assignment",
] as const;

export type UndoableAdminBulkOperationKind = (typeof UNDOABLE_ADMIN_BULK_OPERATION_KINDS)[number];

export const ADMIN_BULK_ITEM_STATUSES = [
  "pending",
  "succeeded",
  "skipped",
  "conflict",
  "failed",
] as const;

export type AdminBulkItemStatus = (typeof ADMIN_BULK_ITEM_STATUSES)[number];

export type AdminBulkOperationSummary = {
  id: string;
  kind: AdminBulkOperationKind;
  createdAt: string;
  expiresAt: string;
  targetLabel: string | null;
  totalCount: number;
  pendingCount: number;
  succeededCount: number;
  skippedCount: number;
  conflictCount: number;
  failedCount: number;
  undoSupported: boolean;
  undoneAt: string | null;
  revertedCount: number;
  canRetry: boolean;
  canUndo: boolean;
};

export type AdminBulkOperationItem = {
  entityId: string;
  status: AdminBulkItemStatus;
  reasonCode: string | null;
  before: string | null;
  after: string | null;
};

export type AdminBulkOperationDetail = AdminBulkOperationSummary & {
  evidence: string | null;
  items: AdminBulkOperationItem[];
};

export type AdminBulkOperationUndoResult = {
  kind: UndoableAdminBulkOperationKind;
  operationId: string;
  revertedCount: number;
  undoneAt: string;
  replayed: boolean;
};

export type AdminBulkOperationState = "undone" | "queued" | "partial" | "done_with_issues" | "done";

export const ADMIN_BULK_RETRY_ENDPOINTS: Readonly<Partial<Record<AdminBulkOperationKind, string>>> =
  {
    crm_tag: "/api/admin/supporters/tag-bulk",
    crm_assignment: "/api/admin/supporters/assignment-bulk",
    volunteer_review: "/api/admin/volunteers/reviewer-bulk",
    adoption_assignment: "/api/admin/adoptions/assignment-bulk",
    animal_review: "/api/admin/animals/review-bulk",
    cms_review: "/api/admin/content/review-bulk",
    sponsorship_followup: "/api/admin/sponsorships/followup-bulk",
  };

export const ADMIN_BULK_OPERATION_WORKSPACE_HREF: Readonly<Record<AdminBulkOperationKind, string>> =
  {
    crm_tag: "/admin/supporters",
    crm_assignment: "/admin/supporters",
    volunteer_review: "/admin/volunteers/people",
    adoption_assignment: "/admin/applications",
    animal_review: "/admin/content?review_kind=animal&review_quality=all",
    cms_review: "/admin/content?review_kind=content&review_quality=all",
    sponsorship_followup: "/admin/sponsorships?status=needs_followup",
    finance_bank_match: "/admin/payments#unmatched-transfers",
  };

export function isUndoableAdminBulkOperationKind(
  kind: AdminBulkOperationKind,
): kind is UndoableAdminBulkOperationKind {
  return (UNDOABLE_ADMIN_BULK_OPERATION_KINDS as readonly string[]).includes(kind);
}

export function adminBulkOperationRetryEndpoint(kind: AdminBulkOperationKind) {
  return ADMIN_BULK_RETRY_ENDPOINTS[kind] ?? null;
}

export function adminBulkOperationState(
  operation: Pick<
    AdminBulkOperationSummary,
    "undoneAt" | "pendingCount" | "succeededCount" | "conflictCount" | "failedCount"
  >,
): AdminBulkOperationState {
  if (operation.undoneAt) return "undone";
  if (operation.pendingCount > 0) {
    return operation.succeededCount > 0 ? "partial" : "queued";
  }
  if (operation.conflictCount > 0 || operation.failedCount > 0) return "done_with_issues";
  return "done";
}

type RawBulkItem = Record<string, unknown>;

type RawOperation = Record<string, unknown> & { items?: unknown };

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function requiredText(value: unknown, field: string): string {
  const found = text(value);
  if (!found) throw new Error(`Invalid operation response: ${field}`);
  return found;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

function itemStatus(value: unknown): AdminBulkItemStatus {
  return typeof value === "string" &&
    (ADMIN_BULK_ITEM_STATUSES as readonly string[]).includes(value)
    ? (value as AdminBulkItemStatus)
    : "failed";
}

function userLabel(userId: unknown, labels: Readonly<Record<string, string>>) {
  const id = text(userId);
  if (!id) return null;
  return labels[id] ?? id;
}

function rawOperation(value: unknown): RawOperation {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid operation response");
  }
  const record = value as RawOperation;
  if (!Array.isArray(record.items)) throw new Error("Invalid operation items");
  return record;
}

function rawItems(raw: RawOperation): RawBulkItem[] {
  return (raw.items as unknown[]).map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error("Invalid operation item");
    }
    return entry as RawBulkItem;
  });
}

export function normalizeAdminBulkOperationDetail(input: {
  kind: AdminBulkOperationKind;
  raw: unknown;
  userLabels?: Readonly<Record<string, string>>;
  undoneAt?: string | null;
  revertedCount?: number;
  now?: number;
}): AdminBulkOperationDetail {
  const { kind } = input;
  const labels = input.userLabels ?? {};
  const raw = rawOperation(input.raw);
  const items = rawItems(raw);
  let targetLabel: string | null = null;
  let evidence: string | null = null;
  const normalizedItems: AdminBulkOperationItem[] = items.map((entry) => {
    if (kind === "finance_bank_match") {
      return {
        entityId: requiredText(entry.paymentId, "paymentId"),
        status: itemStatus(entry.status),
        reasonCode: text(entry.reasonCode),
        before: null,
        after: null,
      };
    }
    const base = {
      entityId: requiredText(entry.entityId, "entityId"),
      status: itemStatus(entry.status),
      reasonCode: text(entry.reasonCode),
    };
    switch (kind) {
      case "crm_tag":
        return {
          ...base,
          before: toStringArray(entry.beforeTags).join(", ") || null,
          after: toStringArray(entry.afterTags).join(", ") || null,
        };
      case "crm_assignment":
      case "sponsorship_followup":
        return {
          ...base,
          before: userLabel(entry.beforeAssignee, labels),
          after: userLabel(entry.afterAssignee, labels),
        };
      case "volunteer_review":
        return {
          ...base,
          before: userLabel(entry.beforeReviewer, labels),
          after: userLabel(entry.afterReviewer, labels),
        };
      case "adoption_assignment":
        return {
          ...base,
          before: userLabel(entry.beforeAssignee, labels),
          after: userLabel(entry.afterAssignee, labels),
        };
      case "animal_review":
      case "cms_review":
        return {
          ...base,
          before: text(entry.beforeClassification),
          after: text(entry.afterClassification),
        };
    }
  });

  switch (kind) {
    case "crm_tag":
      targetLabel = text(raw.tag);
      break;
    case "crm_assignment":
    case "adoption_assignment":
    case "sponsorship_followup":
      targetLabel = userLabel(raw.assigneeUserId, labels);
      break;
    case "volunteer_review":
      targetLabel = userLabel(raw.reviewerUserId, labels);
      break;
    case "animal_review":
    case "cms_review":
      evidence = text(raw.evidence);
      break;
    case "finance_bank_match":
      break;
  }

  const count = (status: AdminBulkItemStatus) =>
    normalizedItems.filter((item) => item.status === status).length;
  const pendingCount = count("pending");
  const succeededCount = count("succeeded");
  const conflictCount = count("conflict");
  const failedCount = count("failed");
  const expiresAt = requiredText(raw.expiresAt, "expiresAt");
  const createdAt = requiredText(raw.createdAt, "createdAt");
  const now = input.now ?? Date.now();
  const undoSupported = isUndoableAdminBulkOperationKind(kind);
  const undoneAt = input.undoneAt ?? null;
  const canRetry =
    Boolean(adminBulkOperationRetryEndpoint(kind)) &&
    pendingCount > 0 &&
    Date.parse(expiresAt) > now;

  return {
    id: requiredText(raw.operationId, "operationId"),
    kind,
    createdAt,
    expiresAt,
    targetLabel,
    totalCount: normalizedItems.length,
    pendingCount,
    succeededCount,
    skippedCount: count("skipped"),
    conflictCount,
    failedCount,
    undoSupported,
    undoneAt,
    revertedCount: input.revertedCount ?? 0,
    canRetry,
    canUndo: undoSupported && succeededCount > 0 && !undoneAt,
    evidence,
    items: normalizedItems,
  };
}
