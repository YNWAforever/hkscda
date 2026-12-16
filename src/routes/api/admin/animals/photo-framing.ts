import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import {
  photoFramingCommandSchema,
  photoFramingSchema,
} from "../../../../lib/animals/photoFraming";
import {
  createSupabaseServiceClient,
  requireAdmin,
} from "../../../../lib/donations/supabase.server";
import {
  InvalidRequestJsonError,
  readBoundedJson,
  RequestBodyTooLargeError,
} from "../../../../lib/http/publicJson.server";

const headers = { "cache-control": "no-store" };

async function handle(request: Request) {
  const respond = (body: unknown, status = 200) => Response.json(body, { status, headers });
  try {
    const client = createSupabaseServiceClient();
    const actor = await requireAdmin(request, ["staff", "admin"], client);
    if (request.method === "GET") {
      const { data, error } = await client
        .from("animal_photo_framing_batches")
        .select("id,created_at,undone_at,item_count")
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return respond(
        (data ?? []).map((batch) => ({
          id: batch.id,
          createdAt: batch.created_at,
          undoneAt: batch.undone_at,
          count: batch.item_count,
        })),
      );
    }

    const command = photoFramingCommandSchema.parse(await readBoundedJson(request, 160 * 1024));
    if (command.action === "preview") {
      const lookup = [];
      for (let index = 0; index < command.proposals.length; index += 8) {
        const sources = command.proposals
          .slice(index, index + 8)
          .map((proposal) => proposal.source);
        lookup.push(
          client
            .from("animals")
            .select(
              "id,name,type,image_url,image_focal_x,image_focal_y,image_card_framing,image_card_framing_batch_id",
            )
            .in("image_url", sources)
            .in("type", ["cat", "dog"])
            .eq("publication_state", "published")
            .is("retired_at", null),
        );
      }
      const responses = await Promise.all(lookup);
      const animals = responses.flatMap(({ data, error }) => {
        if (error) throw error;
        return data ?? [];
      });
      return respond(
        command.proposals.map((proposal) => {
          const matches = animals.filter((animal) => animal.image_url === proposal.source);
          const animal = matches.length === 1 ? matches[0] : null;
          return {
            ...proposal,
            animal: animal && {
              id: animal.id,
              name: animal.name,
              type: animal.type,
              focalX: animal.image_focal_x,
              focalY: animal.image_focal_y,
              framing: photoFramingSchema.nullable().parse(animal.image_card_framing),
              batchId: animal.image_card_framing_batch_id,
            },
          };
        }),
      );
    }
    const { data, error } =
      command.action === "approve"
        ? await client.rpc("approve_animal_card_framing_with_audit", {
            p_actor: actor.authUserId,
            p_batch: command.batchId,
            p_items: command.items,
          })
        : await client.rpc("undo_animal_card_framing_with_audit", {
            p_actor: actor.authUserId,
            p_batch: command.batchId,
          });
    if (error) throw error;
    return respond(data);
  } catch (error) {
    if (error instanceof Response) return respond({ error: "Access denied" }, error.status);
    if (error instanceof z.ZodError || error instanceof InvalidRequestJsonError) {
      return respond({ error: "Invalid photo framing request" }, 422);
    }
    if (error instanceof RequestBodyTooLargeError)
      return respond({ error: "Request too large" }, 413);
    const code = error && typeof error === "object" && "code" in error ? error.code : null;
    if (code === "40001") return respond({ error: "Photo changed since review" }, 409);
    if (code === "22023") return respond({ error: "Invalid photo framing request" }, 422);
    if (code === "P0002") return respond({ error: "Batch not found" }, 404);
    if (code === "42501") return respond({ error: "Access denied" }, 403);
    console.error("Animal card photo framing failed");
    return respond({ error: "Photo framing unavailable" }, 503);
  }
}

export const Route = createFileRoute("/api/admin/animals/photo-framing")({
  server: {
    handlers: {
      GET: ({ request }) => handle(request),
      POST: ({ request }) => handle(request),
    },
  },
});
