import type { DocumentRepository } from "./service";

type PublicDocumentRepository = Pick<
  DocumentRepository,
  "listPublishedAnnualReports" | "listPublishedSlots"
>;

async function defaultRepository() {
  const [{ getSupabaseClient }, { createSupabaseDocumentRepository }] = await Promise.all([
    import("../supabase"),
    import("./repository.server"),
  ]);
  return createSupabaseDocumentRepository(getSupabaseClient());
}

export async function loadPublishedAnnualReports(repository?: PublicDocumentRepository) {
  try {
    return await (repository ?? (await defaultRepository())).listPublishedAnnualReports();
  } catch (error) {
    console.error(error);
    throw new Error("Could not load annual reports");
  }
}

export async function loadPublishedDocumentSlots(
  slotKeys: string[],
  repository?: PublicDocumentRepository,
) {
  try {
    return await (repository ?? (await defaultRepository())).listPublishedSlots(slotKeys);
  } catch (error) {
    console.error(error);
    throw new Error("Could not load document slots");
  }
}
