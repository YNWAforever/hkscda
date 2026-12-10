import type { AnimalGalleryItem } from "../../types/animal";

/**
 * Whether the saved version has any photo the public page can show: the current public main
 * photo, a main photo staged on the draft, or a gallery photo already approved. Pending or
 * rejected gallery photos never go public, so they do not count.
 */
export function hasPublishablePhoto({
  savedImage,
  savedDraftImage,
  gallery,
}: {
  savedImage: string | null;
  savedDraftImage: string | null;
  gallery: Pick<AnimalGalleryItem, "review_status">[];
}): boolean {
  return (
    !!savedImage || !!savedDraftImage || gallery.some((item) => item.review_status === "approved")
  );
}
