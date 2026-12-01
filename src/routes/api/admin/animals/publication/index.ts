import { createFileRoute } from "@tanstack/react-router";
import { readAdminJsonObject } from "../../../../../lib/http/adminJson.server";
import {
  ANIMAL_DRAFT_PHOTO_BUCKET,
  ANIMAL_DRAFT_PHOTO_READ_URL_TTL_SECONDS,
} from "../../../../../lib/animals/animalDraftPhoto";
import { signAnimalDraftPhotoUrls } from "../../../../../lib/animals/animalDraftPhoto.server";
import {
  copyPublishedAnimalMedia,
  type AnimalPublicationMediaCopy,
} from "../../../../../lib/animals/publicationMedia.server";
import { publicationCommandFailure } from "../../../../../lib/animals/publicationCommandFailure";
import {
  InvalidRequestJsonError,
  RequestBodyTooLargeError,
} from "../../../../../lib/http/publicJson.server";
import {
  createSupabaseServiceClient,
  requireAdmin,
} from "../../../../../lib/donations/supabase.server";

/** What `enforce_editorial_review` (20260914162305) raises for an unreviewed version. */
const EDITORIAL_REVIEW_TRIGGER_MESSAGE = "此版本尚未核實為可發布內容，請先完成內容來源審核";

function reviewRequiredResponse() {
  return Response.json(
    {
      error: {
        code: "review_required",
        message: "此已儲存版本尚未通過來源審核，請先完成來源審核再發布。",
      },
    },
    { status: 422, headers: { "cache-control": "no-store" } },
  );
}

const SOURCE_VALUES = new Set(["staff_on_site", "medical_report", "volunteer_report", "other"]);
const UNPUBLISHABLE_VALUES = new Set(["demo", "needs_review"]);

type ReviewAction = { command: Record<string, unknown> } | { response: Response };

function reviewFailure(status: number, code: string, message: string) {
  return Response.json(
    { error: { code, message } },
    { status, headers: { "cache-control": "no-store" } },
  );
}

/**
 * The current revision carries an explicit demo/needs_review finding, so the ordinary
 * publish confirmation may not overwrite it. The editor offers the explicit re-review path
 * (the content review queue) instead; only that path can lift the finding.
 */
function reviewUnpublishableResponse(recorded: Record<string, unknown>) {
  return Response.json(
    {
      error: {
        code: "review_unpublishable",
        message: "此版本已標記為示範或待審核內容，請先完成明確的內容來源重審，然後再發布。",
        classification: recorded.classification === "needs_review" ? "needs_review" : "demo",
        evidence: typeof recorded.evidence === "string" ? recorded.evidence : "",
      },
    },
    { status: 409, headers: { "cache-control": "no-store" } },
  );
}

/**
 * Prepares a review-flow publication command for the current draft revision.
 *
 * `mark_unpublishable` stays a separate explicit review command. An ordinary
 * `publish_with_review` only validates its source/note and creates the preview here: the
 * source confirmation itself is recorded inside publish_animal_publication_once, in the same
 * transaction and under the same draft lock as the publication, so it cannot be interleaved
 * with another staff member's review between preview and publish. The publication commands
 * keep enforcing the review gate and the revision fence exactly as before.
 */
async function recordSourceReviewForCommand(
  client: ReturnType<typeof createSupabaseServiceClient>,
  actorUserId: string,
  command: Record<string, unknown>,
): Promise<ReviewAction> {
  const animalId = command.animal_id;
  const expected = command.expected_revision;
  const source = command.source;
  const note = typeof command.note === "string" ? command.note.trim() : "";
  const unpublishable = command.kind === "mark_unpublishable";

  if (
    typeof animalId !== "string" ||
    !animalId ||
    typeof expected !== "number" ||
    !Number.isSafeInteger(expected) ||
    expected < 0
  ) {
    return { response: reviewFailure(422, "invalid_request", "動物的儲存版本資料不完整") };
  }
  if (!unpublishable && (typeof source !== "string" || !SOURCE_VALUES.has(source))) {
    return { response: reviewFailure(422, "invalid_source", "請選擇來源") };
  }
  if (!unpublishable && source === "other" && !note) {
    return { response: reviewFailure(422, "note_required", "選擇其他來源時必須填寫說明") };
  }

  if (unpublishable) {
    const classification =
      typeof command.classification === "string" && UNPUBLISHABLE_VALUES.has(command.classification)
        ? command.classification
        : "demo";
    // Flagging a revision stays a separate, explicit review command. The ordinary
    // publish-with-review confirmation is recorded inside publish_animal_publication_once,
    // under the same draft lock as the publication, so it cannot be interleaved away by
    // another staff member's review between preview and publish.
    const review = await client.rpc("record_source_review", {
      p_actor: actorUserId,
      p_command: {
        entity_kind: "animal",
        entity_id: animalId,
        expected_revision: String(expected),
        classification,
        ...(typeof source === "string" ? { source } : {}),
        note,
      },
    });
    if (review.error) {
      const code = String(review.error.code ?? "");
      if (code === "42501")
        return { response: reviewFailure(403, "forbidden", "沒有權限執行此操作") };
      if (code === "P0002") return { response: reviewFailure(404, "not_found", "找不到動物資料") };
      return { response: reviewFailure(422, "invalid_source", "無法記錄來源審核") };
    }
    const recorded = review.data as {
      kind?: unknown;
      revision?: unknown;
      evidence?: unknown;
      classification?: unknown;
    } | null;
    if (recorded?.kind === "conflict")
      return {
        response: reviewFailure(409, "stale_draft", "資料已在其他位置更新，請重新載入後再試"),
      };
    if (recorded?.kind === "unpublishable")
      return { response: reviewUnpublishableResponse(recorded) };
    return { command: { kind: "mark_unpublishable", revision: recorded?.revision } };
  }

  const preview = await client.rpc("animal_publication_command", {
    p_actor: actorUserId,
    p_command: { kind: "preview", animal_id: animalId },
  });
  if (preview.error) {
    const code = String(preview.error.code ?? "");
    if (code === "42501")
      return { response: reviewFailure(403, "forbidden", "沒有權限執行此操作") };
    return { response: reviewFailure(409, "stale_preview", "未能建立預覽，請再試一次") };
  }
  const previewData = preview.data as {
    revision?: number;
    preview_id?: unknown;
    body?: Record<string, unknown>;
  } | null;
  const previewId = previewData?.preview_id;
  if (typeof previewId !== "string") {
    return { response: reviewFailure(409, "stale_preview", "未能建立預覽，請再試一次") };
  }
  if (previewData?.revision !== expected)
    return { response: reviewFailure(409, "stale_draft", "The draft has changed") };
  // Publishing means the animal goes public, whatever the draft's publication state said. The
  // publish command copies the preview body verbatim, so the state is set here instead of asking
  // staff to change 發布狀態 and save again before pressing 發布.
  if (previewData?.body && previewData.body.publication_state !== "published") {
    const { error: bodyError } = await client
      .from("animal_publication_preview")
      .update({ body: { ...previewData.body, publication_state: "published" } })
      .eq("id", previewId);
    if (bodyError) {
      return { response: reviewFailure(409, "stale_preview", "未能更新預覽，請再試一次") };
    }
  }
  return {
    command: {
      kind: "publish",
      animal_id: animalId,
      preview_id: previewId,
      // Lets publish_animal_publication_once recognise a second publish of a revision that
      // is already live (separate preview, same draft revision) and replay it.
      expected_revision: expected,
      // The ordinary source confirmation is recorded inside the publish transaction, under
      // the draft lock, so the immutable version reason and the stored approval evidence
      // cannot disagree when two staff members confirm at the same time.
      source,
      note,
    },
  };
}

export const Route = createFileRoute("/api/admin/animals/publication/")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const c = createSupabaseServiceClient();
        const a = await requireAdmin(request, ["staff", "admin"], c);
        let command: Record<string, unknown>;
        try {
          command = await readAdminJsonObject(request);
        } catch (error) {
          if (error instanceof RequestBodyTooLargeError)
            return Response.json(
              { error: "Request body too large" },
              { status: 413, headers: { "cache-control": "no-store" } },
            );
          if (error instanceof InvalidRequestJsonError)
            return Response.json(
              { error: "Invalid JSON body" },
              { status: 400, headers: { "cache-control": "no-store" } },
            );
          throw error;
        }
        // A missing revision becomes SQL NULL and bypasses the draft RPC's
        // stale-write comparison. Enforce the fence before any mutation; a
        // version restore replaces the whole draft, so it is fenced too (BUG-22).
        if (
          (command.kind === "save" || command.kind === "copy") &&
          (typeof command.expected_revision !== "number" ||
            !Number.isSafeInteger(command.expected_revision) ||
            command.expected_revision < 0)
        ) {
          return Response.json(
            { error: "A non-negative integer draft revision is required" },
            { status: 422, headers: { "cache-control": "no-store" } },
          );
        }
        if (command.kind === "unpublish") {
          const { animal_id, expected_revision } = command;
          if (
            typeof animal_id !== "string" ||
            !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(animal_id) ||
            typeof expected_revision !== "number" ||
            !Number.isSafeInteger(expected_revision) ||
            expected_revision < 0
          )
            return reviewFailure(422, "invalid_request", "Invalid animal or revision");
          const { data, error } = await c.rpc("unpublish_animal_with_audit", {
            p_actor: a.authUserId,
            p_animal_id: animal_id,
            p_expected_revision: expected_revision,
          });
          if (error)
            return reviewFailure(
              error.code === "42501" ? 403 : 500,
              "unpublish_failed",
              "Could not unpublish animal",
            );
          if (data?.kind === "conflict")
            return reviewFailure(409, "stale_draft", "The draft has changed");
          if (data?.kind === "not_found")
            return reviewFailure(404, "not_found", "Animal not found");
          return Response.json(data, { headers: { "cache-control": "no-store" } });
        }
        if (command.kind === "publish") {
          delete command.published_image_url;
          delete command.publication_gallery;
          delete command.published_gallery;
          // Only the publish_with_review flow may carry a source confirmation; a direct
          // publish must not be able to fabricate one and skip the editor's review step.
          delete command.source;
          delete command.note;
        }
        if (command.kind === "publish_with_review" || command.kind === "mark_unpublishable") {
          const reviewed = await recordSourceReviewForCommand(c, a.authUserId, command);
          if ("response" in reviewed) return reviewed.response;
          if (command.kind === "mark_unpublishable") {
            return Response.json(
              { result: reviewed.command },
              { headers: { "cache-control": "no-store" } },
            );
          }
          command = reviewed.command;
        }
        const pendingCopies: AnimalPublicationMediaCopy[] = [];
        if (
          command.kind === "publish" &&
          typeof command.preview_id === "string" &&
          typeof command.animal_id === "string"
        ) {
          // Derive media URLs only from a preview owned by this actor and still
          // at the current draft revision. The publish RPC repeats these gates
          // while holding the draft row lock.
          const { data: preview, error: previewError } = await c
            .from("animal_publication_preview")
            .select("body,draft_revision")
            .eq("id", command.preview_id)
            .eq("animal_id", command.animal_id)
            .eq("created_by", a.authUserId)
            .gt("expires_at", new Date().toISOString())
            .maybeSingle();
          if (previewError) throw previewError;
          const { data: draft, error: draftError } = preview
            ? await c
                .from("animal_draft")
                .select("revision")
                .eq("id", command.animal_id)
                .maybeSingle()
            : { data: null, error: null };
          if (draftError) throw draftError;
          const candidateBody = (
            preview && draft && String(preview.draft_revision) === String(draft.revision)
              ? preview.body
              : undefined
          ) as
            | {
                publication_state?: unknown;
                draft_image_path?: unknown;
                gallery?: Array<Record<string, unknown>>;
              }
            | undefined;
          // Only a version with an approved editorial review may expose its
          // private drafts through the public image bucket. The ordinary one-step publish
          // carries command.source: its approval is written inside the publish transaction,
          // so the pre-flight gate applies to the legacy direct-publish command only.
          let body: typeof candidateBody;
          if (candidateBody?.publication_state === "published" && draft) {
            if (command.source === undefined) {
              const { data: review, error: reviewError } = await c
                .from("editorial_content_review")
                .select("classification")
                .eq("entity_kind", "animal")
                .eq("entity_id", command.animal_id)
                .eq("revision_key", String(draft.revision))
                .maybeSingle();
              if (reviewError) throw reviewError;
              // Not a stale draft: a new preview cannot help until this revision
              // is reviewed, so answer a code the editor can act on (BUG-54).
              if (review?.classification !== "approved") return reviewRequiredResponse();
            }
            body = candidateBody;
          }
          if (Array.isArray(body?.gallery)) {
            const publicationGallery = [];
            for (const [galleryIndex, item] of body.gallery.entries()) {
              const next = { ...item };
              if (
                item.review_status === "approved" &&
                typeof item.draft_path === "string" &&
                item.draft_path
              ) {
                const ext =
                  item.draft_path
                    .split(".")
                    .pop()
                    ?.replace(/[^a-z0-9]/gi, "") || "jpg";
                const path =
                  String(command.animal_id) +
                  "/versions/" +
                  String(command.preview_id) +
                  "-" +
                  "gallery-" +
                  galleryIndex +
                  "." +
                  ext;
                // The publication transaction records the copy source. Public
                // Storage receives bytes only after that transaction commits.
                next.url = c.storage.from("animal-images").getPublicUrl(path).data.publicUrl;
                pendingCopies.push({ sourcePath: item.draft_path, publicPath: path });
              }
              publicationGallery.push(next);
            }
            command.publication_gallery = publicationGallery;
            command.published_gallery = publicationGallery
              .filter((item) => item.review_status === "approved" && typeof item.url === "string")
              .sort((left, right) => Number(left.sort_order) - Number(right.sort_order))
              .map((item) => ({ ...item, draft_path: null }));
          }
          if (typeof body?.draft_image_path === "string" && body.draft_image_path) {
            const draftPath = body.draft_image_path;
            const ext =
              draftPath
                .split(".")
                .pop()
                ?.replace(/[^a-z0-9]/gi, "") || "jpg";
            const publicPath = `${command.animal_id}/versions/${command.preview_id}.${ext}`;
            command.published_image_url = c.storage
              .from("animal-images")
              .getPublicUrl(publicPath).data.publicUrl;
            pendingCopies.push({ sourcePath: draftPath, publicPath });
          }
        }
        const { data, error } = await c.rpc(
          command.kind === "publish"
            ? "publish_animal_publication_once"
            : "animal_publication_command",
          {
            p_actor: a.authUserId,
            p_command: command,
          },
        );
        if (!error && command.kind === "preview" && data?.body) {
          const body = data.body as Record<string, unknown>;
          async function previewUrl(path: unknown, fallback: unknown) {
            if (typeof path !== "string" || !path) return fallback;
            const signed = await c.storage.from("animal-draft-images").createSignedUrl(path, 600);
            if (signed.error) throw signed.error;
            return signed.data.signedUrl;
          }
          body.preview_image_url = await previewUrl(body.draft_image_path, body.image_url);
          if (Array.isArray(body.gallery))
            body.gallery = await Promise.all(
              body.gallery.map(async (item: Record<string, unknown>) => ({
                ...item,
                preview_url: await previewUrl(item.draft_path, item.url),
              })),
            );
        }
        if (!error && command.kind === "read" && typeof command.animal_id === "string") {
          const canonical = await c
            .from("animals")
            .select("*")
            .eq("id", command.animal_id)
            .maybeSingle();
          if (canonical.error) throw canonical.error;
          if (data && typeof data === "object") data.animal = canonical.data;
          // The current draft revision's saved review, so the review panel shows a verified
          // revision collapsed instead of reopening as needs_review on every load (CMS-06). The
          // revision key is the same one editorial_review_command writes and publish checks.
          const draft = (data as { draft?: { revision?: unknown } } | null)?.draft;
          if (data && typeof data === "object" && typeof draft?.revision === "number") {
            const { data: review, error: reviewError } = await c
              .from("editorial_content_review")
              .select("classification,evidence")
              .eq("entity_kind", "animal")
              .eq("entity_id", command.animal_id)
              .eq("revision_key", String(draft.revision))
              .maybeSingle();
            if (reviewError) throw reviewError;
            data.review =
              review &&
              typeof review.classification === "string" &&
              typeof review.evidence === "string"
                ? { classification: review.classification, evidence: review.evidence }
                : null;
          }
          // Saved private draft photos (main + gallery) are never public and never stored as
          // URLs: sign them for this staff read only. A thumbnail that cannot be signed is
          // omitted instead of failing the read, so editing never depends on Storage.
          if (typeof command.animal_id === "string" && data && typeof data === "object") {
            const draftBody = (data as { draft?: { body?: unknown } | null }).draft?.body;
            if (draftBody && typeof draftBody === "object") {
              (data as Record<string, unknown>).draft_photo_urls = await signAnimalDraftPhotoUrls({
                animalId: command.animal_id,
                body: draftBody,
                createSignedUrl: async (path) => {
                  const signed = await c.storage
                    .from(ANIMAL_DRAFT_PHOTO_BUCKET)
                    .createSignedUrl(path, ANIMAL_DRAFT_PHOTO_READ_URL_TTL_SECONDS);
                  if (signed.error) throw signed.error;
                  return signed.data.signedUrl;
                },
              });
            }
          }
        }
        if (error) {
          // enforce_editorial_review raises 22023 with this text when the
          // version has no approved review; every other 22023 is a bad draft.
          if (
            command.kind === "publish" &&
            error.code === "22023" &&
            typeof error.message === "string" &&
            error.message.includes(EDITORIAL_REVIEW_TRIGGER_MESSAGE)
          )
            return reviewRequiredResponse();
          const status = error.code === "42501" ? 403 : error.code === "22023" ? 422 : 500;
          const message = status === 422 ? "動物草稿資料無效" : "未能處理動物發布";
          return Response.json(
            command.kind === "publish"
              ? {
                  error: { code: status === 422 ? "invalid_draft" : "publication_failed", message },
                }
              : { error: message },
            { status, headers: { "cache-control": "no-store" } },
          );
        }
        // The publish transaction re-checks the review under the draft lock. An explicit
        // demo/needs_review finding answered here was recorded after the editor's preview
        // (or by the separate mark command), and the ordinary publish must not clear it.
        if (data?.kind === "unpublishable")
          return reviewUnpublishableResponse(data as Record<string, unknown>);
        const commandFailure = publicationCommandFailure(command.kind, data);
        if (commandFailure) {
          return Response.json(commandFailure.body, {
            status: commandFailure.status,
            headers: { "cache-control": "no-store" },
          });
        }
        if (data?.kind === "published" && data.replayed === true) {
          if (typeof data.version_id !== "string")
            throw new Error("Replayed publication is missing its version ID");
          const { data: queued, error: queuedError } = await c
            .from("animal_publication_media_copy")
            .select("source_path,public_path")
            .eq("publication_version_id", data.version_id)
            .is("copied_at", null)
            .limit(50);
          if (queuedError) throw queuedError;
          pendingCopies.splice(
            0,
            pendingCopies.length,
            ...(queued ?? []).map((row) => ({
              sourcePath: row.source_path as string,
              publicPath: row.public_path as string,
            })),
          );
        }
        let mediaPending = false;
        if (data?.kind === "published") {
          for (const copy of pendingCopies) {
            try {
              await copyPublishedAnimalMedia(c, copy);
            } catch (copyError) {
              // The committed copy intent lets the cron repair a failed or
              // ambiguous Storage response without repeating the publish RPC.
              console.error("Animal publication media copy pending", {
                animalId: command.animal_id,
                publicPath: copy.publicPath,
                error: copyError,
              });
              mediaPending = true;
            }
          }
        }
        return Response.json(
          mediaPending && data && typeof data === "object"
            ? { ...data, media_pending: true }
            : data,
          {
            status:
              data?.kind === "conflict"
                ? 409
                : data?.kind === "not_found"
                  ? 404
                  : mediaPending
                    ? 202
                    : 200,
            headers: { "cache-control": "no-store" },
          },
        );
      },
    },
  },
});
