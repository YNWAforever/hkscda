import { safeAnimalFileName } from "./photoUpload";

/**
 * Private animal draft photos live in the `animal-draft-images` bucket and are never public.
 * The editor still needs to show the saved main photo and every saved gallery photo, so the
 * authoring read signs short-lived read URLs for exactly the draft paths of the animal being
 * read.
 *
 * Two rules keep that safe and non-blocking:
 *   - only a canonical object path recorded in the draft is signed: the animal's own UUID as
 *     the first segment, then the UUID version segment and the sanitized file name produced by
 *     `animalPhotoPath` for this bucket (the upload handler keeps its own UUID check private,
 *     so the same path contract is restated here); and
 *   - signing is best-effort: a path that cannot be signed is simply absent from the map,
 *     and the read/editor continue working. Signed URLs are returned to the caller only and
 *     are never written back into the draft or any other table.
 */
export const ANIMAL_DRAFT_PHOTO_BUCKET = "animal-draft-images";

/** Same short lifetime the publish preview already gives private draft URLs. */
export const ANIMAL_DRAFT_PHOTO_READ_URL_TTL_SECONDS = 600;

const STORAGE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The upload handler's safe-name limit (photoUploadDescriptorSchema). */
const MAX_FILE_NAME_LENGTH = 200;

/**
 * Returns the path when it is exactly the canonical draft object path for this animal:
 * `<animal uuid>/<upload version uuid>/<sanitized file name>`.
 *
 * Every draft upload since the private bucket was introduced has been issued by
 * `animalPhotoPath` through `/api/admin/animals/draft-photo-upload-url` (the bucket was added
 * in 20260913073314, the upload handler in eb82709c, and the path builder has kept this shape
 * since), so this is also the historical shape; older two-segment or arbitrary paths are not
 * legitimate draft objects and are not signed.
 */
export function canonicalAnimalDraftPhotoPath(animalId: string, candidate: unknown): string | null {
  if (!STORAGE_UUID.test(animalId) || typeof candidate !== "string") return null;
  const segments = candidate.split("/");
  if (segments.length !== 3) return null;
  const [pathAnimalId, version, fileName] = segments;
  if (pathAnimalId !== animalId || !STORAGE_UUID.test(version)) return null;
  if (!fileName || fileName.length > MAX_FILE_NAME_LENGTH) return null;
  if (fileName === "." || fileName === "..") return null;
  // The name must already be what the upload path builder would emit; anything the sanitizer
  // would rewrite (separators, spaces, quotes, other escapes) is not a canonical path.
  if (safeAnimalFileName(fileName) !== fileName) return null;
  return candidate;
}

/** The private draft paths of one saved draft body that belong to this animal. */
export function animalDraftPhotoPaths(animalId: string, body: unknown): string[] {
  if (!animalId || !body || typeof body !== "object") return [];
  const draft = body as { draft_image_path?: unknown; gallery?: unknown };
  const candidates: unknown[] = [draft.draft_image_path];
  if (Array.isArray(draft.gallery)) {
    for (const item of draft.gallery) {
      if (item && typeof item === "object")
        candidates.push((item as { draft_path?: unknown }).draft_path);
    }
  }
  const seen = new Set<string>();
  const paths: string[] = [];
  for (const candidate of candidates) {
    const path = canonicalAnimalDraftPhotoPath(animalId, candidate);
    if (!path || seen.has(path)) continue;
    seen.add(path);
    paths.push(path);
  }
  return paths;
}
