import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import {
  createSupabaseServiceClient,
  requireAdmin,
} from "../../../../lib/donations/supabase.server";
import {
  InvalidRequestJsonError,
  readBoundedJson,
  RequestBodyTooLargeError,
} from "../../../../lib/http/publicJson.server";

type BulkStatus = "pending" | "succeeded" | "skipped" | "conflict" | "failed";
export type AdoptionAssignmentBulkOperation = {
  operationId: string;
  assigneeUserId: string;
  statusId: string;
  minAgeDays: number;
  filterHash: string;
  createdAt: string;
  expiresAt: string;
  state: "queued" | "partial" | "done" | "failed";
  items: Array<{
    entityId: string;
    status: BulkStatus;
    reasonCode: string | null;
    beforeAssignee: string | null;
    afterAssignee: string | null;
    expectedUpdatedAt: string | null;
    expectedRowVersion: number | null;
  }>;
};

const previewSchema = z.object({
  action: z.literal("preview"),
  ids: z
    .array(z.string().uuid())
    .min(1)
    .max(1000)
    .refine((ids) => new Set(ids).size === ids.length),
  assigneeUserId: z.string().uuid(),
  statusId: z.string().uuid(),
  minAgeDays: z.number().int().min(0).max(3650),
  filterHash: z.string().regex(/^[0-9a-f]{64}$/),
});
const handoffSourceSchema = z
  .object({
    owners: z.array(z.string().uuid()).max(1000),
    includeUnassigned: z.boolean(),
  })
  .strict()
  .refine((source) => source.includeUnassigned || source.owners.length > 0);
const handoffPreviewSchema = z
  .object({
    action: z.literal("handoff_preview"),
    source: handoffSourceSchema,
    assigneeUserId: z.string().uuid(),
    statusId: z.string().uuid(),
    minAgeDays: z.number().int().min(0).max(3650),
    filterHash: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict();
const applySchema = z.object({
  action: z.literal("apply"),
  operationId: z.string().uuid(),
});
const commandSchema = z.discriminatedUnion("action", [
  previewSchema,
  handoffPreviewSchema,
  applySchema,
]);

type Dependencies = {
  authorize: (request: Request) => Promise<string>;
  preview: (
    actor: string,
    ids: string[],
    assigneeUserId: string,
    statusId: string,
    minAgeDays: number,
    filterHash: string,
  ) => Promise<AdoptionAssignmentBulkOperation>;
  handoffPreview?: (
    actor: string,
    sourceOwners: string[],
    includeUnassigned: boolean,
    assigneeUserId: string,
    statusId: string,
    minAgeDays: number,
    filterHash: string,
  ) => Promise<AdoptionAssignmentBulkOperation>;
  read: (actor: string, operationId: string) => Promise<AdoptionAssignmentBulkOperation>;
  applyItem: (
    actor: string,
    operationId: string,
    entityId: string,
  ) => Promise<{
    entityId: string;
    status: BulkStatus;
    reasonCode: string | null;
  }>;
};

export function createAdoptionAssignmentBulkHandler(deps: Dependencies) {
  return async (request: Request): Promise<Response> => {
    const headers = { "cache-control": "no-store" };
    if (request.method !== "GET" && request.method !== "POST") {
      return Response.json({ error: "Method not allowed" }, { status: 405, headers });
    }
    try {
      const actor = await deps.authorize(request);
      if (request.method === "GET") {
        const id = new URL(request.url).searchParams.get("operationId");
        if (!z.string().uuid().safeParse(id).success) {
          return Response.json({ error: "Invalid operation" }, { status: 400, headers });
        }
        return Response.json(await deps.read(actor, id!), { headers });
      }
      const raw = await readBoundedJson(request, 128 * 1024);
      const command = commandSchema.parse(raw);
      if (command.action === "preview") {
        return Response.json(
          await deps.preview(
            actor,
            command.ids,
            command.assigneeUserId,
            command.statusId,
            command.minAgeDays,
            command.filterHash,
          ),
          { headers },
        );
      }
      if (command.action === "handoff_preview") {
        if (!deps.handoffPreview) {
          return Response.json(
            { error: "Bulk operation temporarily unavailable" },
            { status: 503, headers },
          );
        }
        return Response.json(
          await deps.handoffPreview(
            actor,
            command.source.owners,
            command.source.includeUnassigned,
            command.assigneeUserId,
            command.statusId,
            command.minAgeDays,
            command.filterHash,
          ),
          { headers },
        );
      }
      const operation = await deps.read(actor, command.operationId);
      for (const item of operation.items.filter((row) => row.status === "pending").slice(0, 25)) {
        await deps.applyItem(actor, command.operationId, item.entityId);
      }
      return Response.json(await deps.read(actor, command.operationId), { headers });
    } catch (error) {
      if (error instanceof Response) {
        return Response.json({ error: "Access denied" }, { status: error.status, headers });
      }
      if (error instanceof RequestBodyTooLargeError) {
        return Response.json({ error: "Request too large" }, { status: 413, headers });
      }
      if (error instanceof z.ZodError || error instanceof InvalidRequestJsonError) {
        return Response.json({ error: "Invalid bulk request" }, { status: 400, headers });
      }
      const code = error && typeof error === "object" && "code" in error ? error.code : null;
      if (code === "42501")
        return Response.json({ error: "Access denied" }, { status: 403, headers });
      if (code === "22023")
        return Response.json({ error: "Invalid bulk request" }, { status: 400, headers });
      if (code === "P0001")
        return Response.json({ error: "Preview expired" }, { status: 409, headers });
      if (code === "P0002")
        return Response.json(
          { error: "No records match this handoff source" },
          { status: 409, headers },
        );
      console.error("Adoption assignment bulk request failed");
      return Response.json(
        { error: "Bulk operation temporarily unavailable" },
        { status: 503, headers },
      );
    }
  };
}

function liveHandler(request: Request) {
  const client = createSupabaseServiceClient();
  const rpc = async (
    name: string,
    args: Record<string, unknown>,
  ): Promise<AdoptionAssignmentBulkOperation> => {
    const { data, error } = await client.rpc(name, args);
    if (error) throw error;
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw new Error("Invalid bulk response");
    return data as AdoptionAssignmentBulkOperation;
  };
  return createAdoptionAssignmentBulkHandler({
    authorize: async (input) => (await requireAdmin(input, ["admin"], client)).authUserId,
    preview: (actor, ids, assigneeUserId, statusId, minAgeDays, filterHash) =>
      rpc("create_adoption_assignment_bulk_preview", {
        p_actor: actor,
        p_ids: ids,
        p_assignee: assigneeUserId,
        p_status: statusId,
        p_min_age_days: minAgeDays,
        p_filter_hash: filterHash,
      }),
    handoffPreview: (
      actor,
      sourceOwners,
      includeUnassigned,
      assigneeUserId,
      statusId,
      minAgeDays,
      filterHash,
    ) =>
      rpc("create_adoption_assignment_handoff_preview", {
        p_actor: actor,
        p_source_owners: sourceOwners,
        p_include_unassigned: includeUnassigned,
        p_assignee: assigneeUserId,
        p_status: statusId,
        p_min_age_days: minAgeDays,
        p_filter_hash: filterHash,
      }),
    read: (actor, operationId) =>
      rpc("get_adoption_assignment_bulk_operation", {
        p_actor: actor,
        p_operation: operationId,
      }),
    applyItem: async (actor, operationId, entityId) => {
      const { data, error } = await client.rpc("apply_adoption_assignment_bulk_item", {
        p_actor: actor,
        p_operation: operationId,
        p_case: entityId,
      });
      if (error) throw error;
      return data as { entityId: string; status: BulkStatus; reasonCode: string | null };
    },
  })(request);
}

export const Route = createFileRoute("/api/admin/adoptions/assignment-bulk")({
  server: {
    handlers: {
      GET: ({ request }) => liveHandler(request),
      POST: ({ request }) => liveHandler(request),
    },
  },
});
