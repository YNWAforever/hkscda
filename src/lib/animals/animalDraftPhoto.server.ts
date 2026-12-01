import { animalDraftPhotoPaths } from "./animalDraftPhoto";

export type AnimalDraftPhotoSigner = (path: string) => Promise<string | null>;

/**
 * Signs the saved private draft photos of one animal for the authoring read.
 *
 * A thumbnail is a convenience, not part of the draft's integrity: a missing Storage object,
 * a storage outage or a signing exception omits that path from the map (and logs once) instead
 * of failing the read. The editor keeps its normal editing and saving behaviour without a
 * thumbnail.
 */
export async function signAnimalDraftPhotoUrls({
  animalId,
  body,
  createSignedUrl,
}: {
  animalId: string;
  body: unknown;
  createSignedUrl: AnimalDraftPhotoSigner;
}): Promise<Record<string, string>> {
  const urls: Record<string, string> = {};
  await Promise.all(
    animalDraftPhotoPaths(animalId, body).map(async (path) => {
      try {
        const url = await createSignedUrl(path);
        if (url) urls[path] = url;
      } catch {
        // A thumbnail failure must never fail the read or leak a signed URL, a private object
        // path or a Storage error payload into the logs.
        console.error("Animal draft photo thumbnail unavailable");
      }
    }),
  );
  return urls;
}
