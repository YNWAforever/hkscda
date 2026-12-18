export type PhotoDraftAnimal = {
  name?: string | null;
  name_en?: string | null;
  type?: string | null;
  gender?: string | null;
  age?: string | null;
  age_en?: string | null;
  status?: string | null;
  publication_state?: string | null;
  image_url?: string | null;
  public_profile?: unknown;
};

/** Attach a private draft photo without changing publication or the current public image. */
export function draftBodyWithPhoto(
  current: Record<string, unknown> | null,
  animal: PhotoDraftAnimal | null,
  path: string,
) {
  const source = current ?? {
    name: animal?.name ?? "",
    name_en: animal?.name_en ?? null,
    type: animal?.type,
    gender: animal?.gender,
    age: animal?.age ?? "",
    age_en: animal?.age_en ?? null,
    status: animal?.status,
    publication_state: animal?.publication_state ?? "draft",
    image_url: animal?.image_url ?? null,
    public_profile: animal?.public_profile ?? {},
    gallery: [],
  };
  return {
    ...source,
    image_url: source.image_url ?? null,
    publication_state: source.publication_state ?? "draft",
    draft_image_path: path,
    gallery: Array.isArray(source.gallery) ? source.gallery : [],
  };
}
