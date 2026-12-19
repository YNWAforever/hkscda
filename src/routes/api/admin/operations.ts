import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { createSupabaseServiceClient, requireAdmin } from "../../../lib/donations/supabase.server";
import {
  InvalidRequestJsonError,
  readBoundedJson,
  RequestBodyTooLargeError,
} from "../../../lib/http/publicJson.server";
import {
  ADMIN_BULK_OPERATION_KINDS,
  UNDOABLE_ADMIN_BULK_OPERATION_KINDS,
  isUndoableAdminBulkOperationKind,
  normalizeAdminBulkOperationDetail,
  type AdminBulkOperationDetail,
  type AdminBulkOperationKind,
  type AdminBulkOperationSummary,
  type AdminBulkOperationUndoResult,
  type UndoableAdminBulkOperationKind,
} from "../../../lib/operations/adminBulkOperations";

const headers = { "cache-control": "no-store" };
const uuid = z.string().uuid();
const kindSchema = z.enum(ADMIN_BULK_OPERATION_KINDS);
const undoKindSchema = z.enum(UNDOABLE_ADMIN_BULK_OPERATION_KINDS);
const undoCommandSchema = z
  .object({
    action: z.literal("undo"),
    kind: undoKindSchema,
    operationId: uuid,
  })
  .strict();

const summarySchema = z.object({
  id: uuid,
  kind: kindSchema,
  createdAt: z.string(),
  expiresAt: z.string(),
  targetLabel: z.string().nullable(),
  totalCount: z.number().int().nonnegative(),
  pendingCount: z.number().int().nonnegative(),
  succeededCount: z.number().int().nonnegative(),
  skippedCount: z.number().int().nonnegative(),
  conflictCount: z.number().int().nonnegative(),
  failedCount: z.number().int().nonnegative(),
  undoSupported: z.boolean(),
  undoneAt: z.string().nullable(),
  revertedCount: z.number().int().nonnegative(),
  canRetry: z.boolean(),
  canUndo: z.boolean(),
});

const undoResultSchema = z.object({
  kind: undoKindSchema,
  operationId: uuid,
  revertedCount: z.number().int().nonnegative(),
  undoneAt: z.string(),
  replayed: z.boolean(),
});

const READ_RPCS: Record<AdminBulkOperationKind, string> = {
  crm_tag: "get_crm_tag_bulk_operation",
  crm_assignment: "get_crm_assignment_bulk_operation",
  volunteer_review: "get_volunteer_review_bulk_operation",
  adoption_assignment: "get_adoption_assignment_bulk_operation",
  animal_review: "get_animal_review_bulk_operation",
  cms_review: "get_cms_review_bulk_operation",
  sponsorship_followup: "get_sponsorship_followup_bulk_operation",
  finance_bank_match: "get_finance_bank_match_operation",
};

const UNDO_RPCS: Record<UndoableAdminBulkOperationKind, string> = {
  crm_tag: "undo_crm_tag_bulk_operation",
  crm_assignment: "undo_crm_assignment_bulk_operation",
  volunteer_review: "undo_volunteer_review_bulk_operation",
  adoption_assignment: "undo_adoption_assignment_bulk_operation",
};

type Dependencies = {
  authorize: (request: Request) => Promise<string>;
  list: (actor: string, limit: number) => Promise<AdminBulkOperationSummary[]>;
  detail: (
    actor: string,
    kind: AdminBulkOperationKind,
    operationId: string,
  ) => Promise<AdminBulkOperationDetail>;
  undo: (
    actor: string,
    kind: UndoableAdminBulkOperationKind,
    operationId: string,
  ) => Promise<AdminBulkOperationUndoResult>;
};

export function createAdminOperationsHandler(deps: Dependencies) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "GET" && request.method !== "POST") {
      return Response.json({ error: "Method not allowed" }, { status: 405, headers });
    }
    try {
      const actor = await deps.authorize(request);
      if (request.method === "GET") {
        const params = new URL(request.url).searchParams;
        const operationId = params.get("operationId");
        if (operationId !== null) {
          const kind = kindSchema.safeParse(params.get("kind"));
          if (!uuid.safeParse(operationId).success || !kind.success) {
            return Response.json({ error: "Invalid operation" }, { status: 400, headers });
          }
          return Response.json(await deps.detail(actor, kind.data, operationId), { headers });
        }
        const rawLimit = params.get("limit");
        let limit = 30;
        if (rawLimit !== null) {
          const parsed = z.coerce.number().int().min(1).max(100).safeParse(rawLimit);
          if (!parsed.success) {
            return Response.json({ error: "Invalid operation limit" }, { status: 400, headers });
          }
          limit = parsed.data;
        }
        return Response.json(await deps.list(actor, limit), { headers });
      }

      const command = undoCommandSchema.parse(await readBoundedJson(request, 64 * 1024));
      return Response.json(await deps.undo(actor, command.kind, command.operationId), { headers });
    } catch (error) {
      if (error instanceof Response) {
        return Response.json({ error: "Access denied" }, { status: error.status, headers });
      }
      if (error instanceof RequestBodyTooLargeError) {
        return Response.json({ error: "Request too large" }, { status: 413, headers });
      }
      if (error instanceof z.ZodError || error instanceof InvalidRequestJsonError) {
        return Response.json({ error: "Invalid operation request" }, { status: 400, headers });
      }
      const code = error && typeof error === "object" && "code" in error ? error.code : null;
      if (code === "42501") {
        return Response.json({ error: "Access denied" }, { status: 403, headers });
      }
      if (code === "22023") {
        return Response.json({ error: "Invalid operation request" }, { status: 400, headers });
      }
      if (code === "40001" || code === "P0001") {
        return Response.json({ error: "Operation changed since review" }, { status: 409, headers });
      }
      if (code === "P0002") {
        return Response.json({ error: "Operation not found" }, { status: 404, headers });
      }
      console.error("Admin operation center request failed");
      return Response.json({ error: "Operation center unavailable" }, { status: 503, headers });
    }
  };
}

type SupabaseClient = ReturnType<typeof createSupabaseServiceClient>;

function userIdsFromRaw(raw: unknown) {
  const ids = new Set<string>();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  const record = raw as Record<string, unknown>;
  for (const key of ["assigneeUserId", "reviewerUserId"]) {
    if (typeof record[key] === "string") ids.add(record[key]);
  }
  if (Array.isArray(record.items)) {
    for (const item of record.items) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const row = item as Record<string, unknown>;
      for (const key of ["beforeAssignee", "afterAssignee", "beforeReviewer", "afterReviewer"]) {
        if (typeof row[key] === "string") ids.add(row[key]);
      }
    }
  }
  return [...ids];
}

async function loadUserLabels(client: SupabaseClient, ids: string[]) {
  if (ids.length === 0) return {};
  const { data, error } = await client
    .from("admin_user")
    .select("auth_user_id,email")
    .in("auth_user_id", ids);
  if (error) throw error;
  const labels: Record<string, string> = {};
  for (const row of data ?? []) {
    if (typeof row.auth_user_id === "string" && typeof row.email === "string") {
      labels[row.auth_user_id] = row.email;
    }
  }
  return labels;
}

async function loadUndoMeta(
  client: SupabaseClient,
  kind: AdminBulkOperationKind,
  operationId: string,
) {
  if (!isUndoableAdminBulkOperationKind(kind)) return { undoneAt: null, revertedCount: 0 };
  const { data, error } = await client
    .from("admin_operation_reversal")
    .select("reverted_count,created_at")
    .eq("operation_kind", kind)
    .eq("operation_id", operationId)
    .maybeSingle();
  if (error) throw error;
  return {
    undoneAt: typeof data?.created_at === "string" ? data.created_at : null,
    revertedCount: typeof data?.reverted_count === "number" ? data.reverted_count : 0,
  };
}

function liveHandler(request: Request) {
  const client = createSupabaseServiceClient();
  return createAdminOperationsHandler({
    authorize: async (input) =>
      (await requireAdmin(input, ["staff", "admin", "treasurer"], client)).authUserId,
    list: async (actor, limit) => {
      const { data, error } = await client.rpc("list_admin_bulk_operations", {
        p_actor: actor,
        p_limit: limit,
      });
      if (error) throw error;
      return z.array(summarySchema).parse(data);
    },
    detail: async (actor, kind, operationId) => {
      const { data, error } = await client.rpc(READ_RPCS[kind], {
        p_actor: actor,
        p_operation: operationId,
      });
      if (error) throw error;
      const [userLabels, undoMeta] = await Promise.all([
        loadUserLabels(client, userIdsFromRaw(data)),
        loadUndoMeta(client, kind, operationId),
      ]);
      return normalizeAdminBulkOperationDetail({
        kind,
        raw: data,
        userLabels,
        undoneAt: undoMeta.undoneAt,
        revertedCount: undoMeta.revertedCount,
      });
    },
    undo: async (actor, kind, operationId) => {
      const { data, error } = await client.rpc(UNDO_RPCS[kind], {
        p_actor: actor,
        p_operation: operationId,
      });
      if (error) throw error;
      return undoResultSchema.parse(data);
    },
  })(request);
}

export const Route = createFileRoute("/api/admin/operations")({
  server: {
    handlers: {
      GET: ({ request }) => liveHandler(request),
      POST: ({ request }) => liveHandler(request),
    },
  },
});
