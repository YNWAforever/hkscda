import { AdminApiError } from "../../lib/admin/session";

/**
 * Whether a draft save failed only because another editor moved the draft revision (CMS-01).
 * The publication route answers that case with `409 {error:{code:"stale_draft"}}`.
 */
export function isStaleDraftSave(error: unknown): boolean {
  return error instanceof AdminApiError && error.status === 409 && error.code === "stale_draft";
}

export type AnimalDraftSaveOutcome =
  | { status: "saved"; revision: number }
  | { status: "rebased"; revision: number; body: Record<string, unknown> }
  | { status: "invalid" }
  | { status: "failed" };

/** Return the exact stored body and revision together so the editor can reconcile concurrent edits. */
export async function saveAnimalDraft(options: {
  save: () => Promise<{ revision: number }>;
  readDraft: () => Promise<{ draft: { revision: number; body: Record<string, unknown> } | null }>;
}): Promise<AnimalDraftSaveOutcome> {
  try {
    const saved = await options.save();
    return { status: "saved", revision: saved.revision };
  } catch (error) {
    if (error instanceof AdminApiError && error.status === 422) return { status: "invalid" };
    if (!isStaleDraftSave(error)) return { status: "failed" };
  }

  try {
    const { draft } = await options.readDraft();
    return typeof draft?.revision === "number" && draft.body && typeof draft.body === "object"
      ? { status: "rebased", revision: draft.revision, body: draft.body }
      : { status: "failed" };
  } catch {
    // The re-read is the only way to recover from the stale revision. If it fails too, the
    // editor shows the ordinary save error and the next save retries the read.
    return { status: "failed" };
  }
}
