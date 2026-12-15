import type { SupabaseClient } from "@supabase/supabase-js";

import { loadPublishedDocumentSlots } from "../documents/public.server";
import { createSupabaseDocumentRepository } from "../documents/repository.server";
import type { DocumentSlot } from "../documents/types";
import { createSupabaseServiceClient } from "../donations/supabase.server";
import { adoptionInstructionContentSchema } from "../adoptionInstructions/schemas";
import {
  AdoptionInstructionSchemaUnavailableError,
  createSupabaseAdoptionInstructionRepository,
} from "../adoptionInstructions/repository.server";
import { initialAdoptionInstructionContent } from "../adoptionInstructions/content";
import type { AdoptionInstructionContent } from "../adoptionInstructions/types";
import { createSupabaseAdoptionInformationRepository } from "./repository.server";
import type { AdoptionInformationRepository } from "./service";
import type { AdoptionFee, AdoptionRuleContent, CareTopic, DogFriendlyEstate } from "./types";

export const POST_ADOPTION_GUIDE_SLOT_KEY = "post_adoption_guide";
export const POST_ADOPTION_GUIDE_SLOT_KEYS = [
  "post_adoption_guide_cat",
  "post_adoption_guide_dog",
  "post_adoption_guide_general",
  POST_ADOPTION_GUIDE_SLOT_KEY,
] as const;

const postAdoptionGuideSpecies = [
  { species: "cat", slotKey: "post_adoption_guide_cat" },
  { species: "dog", slotKey: "post_adoption_guide_dog" },
  { species: "general", slotKey: "post_adoption_guide_general" },
] as const;

export type PublicAdoptionGuideGroup = {
  species: "cat" | "dog" | "general";
  documents: Array<DocumentSlot["document"]>;
};

export type PublicAdoptionPageData = {
  copy: AdoptionInstructionContent;
  feesBySpecies: { dog: AdoptionFee[]; cat: AdoptionFee[] };
  estates: DogFriendlyEstate[];
  guideGroups: PublicAdoptionGuideGroup[];
  rules: AdoptionRuleContent[];
  careTopics: { cat: CareTopic[]; dog: CareTopic[] };
};

type PublicRepository = Pick<AdoptionInformationRepository, "listPublic">;
type GuideLoader = (slotKeys: string[]) => Promise<DocumentSlot[]>;
type CopyLoader = () => Promise<AdoptionInstructionContent>;

function guideDocuments(slots: DocumentSlot[], slotKey: string) {
  const variants = (["zh-HK", "en"] as const).flatMap((language) => {
    const slot = slots.find((entry) => entry.slotKey === slotKey && entry.language === language);
    return slot ? [[slot.document.id, slot.document] as const] : [];
  });
  return [...new Map(variants).values()];
}

export function createPublicAdoptionPageReader({
  adoptionRepository,
  loadGuides,
  loadCopy,
}: {
  adoptionRepository: PublicRepository;
  loadGuides: GuideLoader;
  loadCopy: CopyLoader;
}) {
  return async (): Promise<PublicAdoptionPageData> => {
    const [information, slots, copy] = await Promise.all([
      adoptionRepository.listPublic(),
      loadGuides([...POST_ADOPTION_GUIDE_SLOT_KEYS]),
      loadCopy(),
    ]);
    const fees = information.fees
      .filter((fee) => fee.isPublished)
      .sort((left, right) => left.sortOrder - right.sortOrder);
    const publishedGuides = slots.filter(
      (slot) =>
        POST_ADOPTION_GUIDE_SLOT_KEYS.includes(
          slot.slotKey as (typeof POST_ADOPTION_GUIDE_SLOT_KEYS)[number],
        ) &&
        slot.isPublished &&
        slot.document.kind === "adoption_guide" &&
        slot.document.isPublished &&
        (slot.document.language === slot.language || slot.document.language === "bilingual") &&
        Boolean(slot.document.fileUrl),
    );
    const guideGroups = postAdoptionGuideSpecies
      .map(({ species, slotKey }) => {
        const documents = guideDocuments(publishedGuides, slotKey);
        return {
          species,
          documents:
            species === "general" && documents.length === 0
              ? guideDocuments(publishedGuides, POST_ADOPTION_GUIDE_SLOT_KEY)
              : documents,
        };
      })
      .filter((group) => group.documents.length > 0);

    const rules = information.rules
      .filter((rule) => rule.isPublished)
      .sort((left, right) => left.sortOrder - right.sortOrder);
    const careTopics = information.careTopics
      .filter((topic) => topic.isPublished)
      .sort((left, right) => left.sortOrder - right.sortOrder);

    return {
      copy,
      feesBySpecies: {
        dog: fees.filter((fee) => fee.animalType === "dog"),
        cat: fees.filter((fee) => fee.animalType === "cat"),
      },
      estates: information.estates
        .filter((estate) => estate.isPublished)
        .sort(
          (left, right) =>
            left.sortOrder - right.sortOrder ||
            left.estateName.localeCompare(right.estateName, "zh-HK"),
        ),
      guideGroups,
      rules,
      careTopics: {
        cat: careTopics.filter((topic) => topic.animalType === "cat"),
        dog: careTopics.filter((topic) => topic.animalType === "dog"),
      },
    };
  };
}

export function createPublicAdoptionPageReaderFromClient(client: SupabaseClient) {
  const documentRepository = createSupabaseDocumentRepository(client);
  const adoptionInstructionRepository = createSupabaseAdoptionInstructionRepository(client);
  return createPublicAdoptionPageReader({
    adoptionRepository: createSupabaseAdoptionInformationRepository(client),
    loadGuides: (slotKeys) => loadPublishedDocumentSlots(slotKeys, documentRepository),
    async loadCopy() {
      try {
        const revision = await adoptionInstructionRepository.getPublished();
        if (!revision || revision.state !== "published") {
          throw new Error("Published adoption instructions were not found");
        }
        return adoptionInstructionContentSchema.parse(revision.content);
      } catch (error) {
        if (error instanceof AdoptionInstructionSchemaUnavailableError) {
          return initialAdoptionInstructionContent;
        }
        throw error;
      }
    },
  });
}

export async function loadPublicAdoptionPage(
  load = createPublicAdoptionPageReaderFromClient(createSupabaseServiceClient()),
) {
  try {
    return await load();
  } catch (error) {
    throw new Error("Could not load adoption information", { cause: error });
  }
}
