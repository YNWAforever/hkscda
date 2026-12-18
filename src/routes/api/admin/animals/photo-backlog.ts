import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { requireAdmin } from "../../../../lib/admin/session.server";
import { draftBodyWithPhoto } from "../../../../lib/animals/photoBacklog";
import { createSupabaseServiceClient } from "../../../../lib/donations/supabase.server";
import { readAdminJson } from "../../../../lib/http/adminJson.server";

const commandSchema = z.discriminatedUnion("kind", [
  z
    .object({ kind: z.literal("next"), skip: z.array(z.string().uuid()).max(100).default([]) })
    .strict(),
  z.object({ kind: z.literal("decline"), animalId: z.string().uuid() }).strict(),
  z
    .object({
      kind: z.literal("attach"),
      animalId: z.string().uuid(),
      expectedRevision: z.number().int().nonnegative().nullable(),
      path: z.string().min(1).max(500),
    })
    .strict(),
]);

const noStore = { "cache-control": "no-store" };

export const Route = createFileRoute("/api/admin/animals/photo-backlog")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const client = createSupabaseServiceClient();
        let admin;
        try {
          admin = await requireAdmin(request, ["staff", "admin"], client);
          const command = commandSchema.parse(await readAdminJson(request));
          if (command.kind === "next") {
            const { data, error } = await client.rpc("admin_photo_backlog", {
              p_actor: admin.authUserId,
              p_skip: command.skip,
            });
            if (error) throw error;
            return Response.json(data, { headers: noStore });
          }
          if (command.kind === "decline") {
            const { data, error } = await client.rpc("decline_animal_public_photo", {
              p_actor: admin.authUserId,
              p_animal: command.animalId,
            });
            if (error) throw error;
            return Response.json(data, { headers: noStore });
          }

          const [animal, draft] = await Promise.all([
            client.from("animals").select("*").eq("id", command.animalId).maybeSingle(),
            client
              .from("animal_draft")
              .select("revision,body")
              .eq("id", command.animalId)
              .maybeSingle(),
          ]);
          if (animal.error) throw animal.error;
          if (draft.error) throw draft.error;
          if (!animal.data)
            return Response.json({ kind: "not_found" }, { status: 404, headers: noStore });
          const revision = draft.data?.revision ?? null;
          if (revision !== command.expectedRevision) {
            return Response.json({ kind: "conflict" }, { status: 409, headers: noStore });
          }
          const { data, error } = await client.rpc("animal_publication_command", {
            p_actor: admin.authUserId,
            p_command: {
              kind: "save",
              animal_id: command.animalId,
              expected_revision: revision ?? 0,
              body: draftBodyWithPhoto(
                (draft.data?.body as Record<string, unknown> | null) ?? null,
                animal.data,
                command.path,
              ),
            },
          });
          if (error) throw error;
          return Response.json(data, { headers: noStore });
        } catch (error) {
          if (error instanceof Response) return error;
          if (error instanceof z.ZodError) {
            return Response.json({ error: "invalid" }, { status: 400, headers: noStore });
          }
          const code = (error as { code?: string }).code;
          return Response.json(
            { error: "unavailable" },
            { status: code === "42501" ? 403 : 500, headers: noStore },
          );
        }
      },
    },
  },
});
