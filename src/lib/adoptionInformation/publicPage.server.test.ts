import { initialAdoptionInstructionContent } from "../adoptionInstructions/content";
import { describe, expect, test } from "bun:test";

import type { DocumentSlot } from "../documents/types";
import {
  POST_ADOPTION_GUIDE_SLOT_KEY,
  loadPublicAdoptionPage,
  createPublicAdoptionPageReader,
} from "./publicPage.server";

const guide = (
  language: "zh-HK" | "en",
  id: string,
  slotKey = POST_ADOPTION_GUIDE_SLOT_KEY,
): DocumentSlot => ({
  id: "slot-" + id,
  slotKey,
  language,
  isPublished: true,
  document: {
    id,
    kind: "adoption_guide",
    title: language === "zh-HK" ? "領養後須知" : "What to know after adopting a cat",
    language,
    bucketName: "site-documents",
    objectPath: language === "zh-HK" ? "adoption/guides/zh.pdf" : "adoption/guides/en.pdf",
    fileUrl: "https://cdn.test/" + language + ".pdf",
    mimeType: "application/pdf",
    byteSize: 1024,
    checksumSha256: null,
    isPublished: true,
    sortOrder: language === "zh-HK" ? 0 : 1,
    createdAt: "2026-07-18T00:00:00.000Z",
    updatedAt: "2026-07-18T00:00:00.000Z",
  },
});

describe("public adoption information page reader", () => {
  test("groups complete bilingual guide slots by species", async () => {
    const calls: string[][] = [];
    const read = createPublicAdoptionPageReader({
      loadCopy: async () => initialAdoptionInstructionContent,
      adoptionRepository: {
        async listPublic() {
          return {
            fees: [
              {
                id: "fee-cat",
                version: 1,
                animalType: "cat" as const,
                itemName: "Cat",
                priceHkd: "500",
                sortOrder: 1,
                isPublished: true,
              },
              {
                id: "fee-dog",
                version: 1,
                animalType: "dog" as const,
                itemName: "Dog",
                priceHkd: "1,000",
                sortOrder: 0,
                isPublished: true,
              },
            ],
            estates: [],
            rules: [],
            careTopics: [],
          };
        },
      },
      async loadGuides(slotKeys) {
        calls.push(slotKeys);
        return [
          guide("en", "guide-en", "post_adoption_guide_cat"),
          guide("zh-HK", "guide-zh", "post_adoption_guide_cat"),
        ];
      },
    });

    const result = await read();
    expect(result.feesBySpecies.dog.map((fee) => fee.id)).toEqual(["fee-dog"]);
    expect(result.feesBySpecies.cat.map((fee) => fee.id)).toEqual(["fee-cat"]);
    expect(result.estates).toEqual([]);
    expect(result.guideGroups).toEqual([
      {
        species: "cat",
        documents: [
          expect.objectContaining({ language: "zh-HK" }),
          expect.objectContaining({ language: "en" }),
        ],
      },
    ]);
    expect(calls).toEqual([
      [
        "post_adoption_guide_cat",
        "post_adoption_guide_dog",
        "post_adoption_guide_general",
        POST_ADOPTION_GUIDE_SLOT_KEY,
      ],
    ]);
  });

  test("falls back to legacy slots before a coordinated release exists", async () => {
    const read = createPublicAdoptionPageReader({
      loadCopy: async () => initialAdoptionInstructionContent,
      adoptionRepository: {
        async listPublic() {
          return { fees: [], estates: [], rules: [], careTopics: [] };
        },
      },
      async loadGuides() {
        return [guide("zh-HK", "guide-zh"), guide("en", "guide-en")];
      },
    });

    expect((await read()).guideGroups).toEqual([
      {
        species: "general",
        documents: [
          expect.objectContaining({ id: "guide-zh", language: "zh-HK" }),
          expect.objectContaining({ id: "guide-en", language: "en" }),
        ],
      },
    ]);
  });

  test("shows each published guide without an unpublished or wrongly slotted translation", async () => {
    const unpublished = guide("en", "guide-en", "post_adoption_guide_dog");
    unpublished.document.isPublished = false;
    const wrongLanguage = guide("en", "wrong-en", "post_adoption_guide_cat");
    wrongLanguage.document.language = "zh-HK";
    const read = createPublicAdoptionPageReader({
      loadCopy: async () => initialAdoptionInstructionContent,
      adoptionRepository: {
        async listPublic() {
          return { fees: [], estates: [], rules: [], careTopics: [] };
        },
      },
      async loadGuides() {
        return [
          guide("zh-HK", "guide-dog", "post_adoption_guide_dog"),
          guide("zh-HK", "guide-cat", "post_adoption_guide_cat"),
          unpublished,
          wrongLanguage,
        ];
      },
    });

    const { guideGroups } = await read();
    expect(
      guideGroups.map(({ species, documents }) => [species, documents.map(({ id }) => id)]),
    ).toEqual([
      ["cat", ["guide-cat"]],
      ["dog", ["guide-dog"]],
    ]);
  });

  test("keeps a genuine generic bilingual document alongside a species-specific guide", async () => {
    const bilingual = guide("zh-HK", "general-bilingual");
    bilingual.document.language = "bilingual";
    const read = createPublicAdoptionPageReader({
      loadCopy: async () => initialAdoptionInstructionContent,
      adoptionRepository: {
        async listPublic() {
          return { fees: [], estates: [], rules: [], careTopics: [] };
        },
      },
      async loadGuides() {
        return [
          bilingual,
          { ...bilingual, id: "second-slot", language: "en" },
          guide("zh-HK", "guide-cat", "post_adoption_guide_cat"),
        ];
      },
    });

    expect((await read()).guideGroups).toEqual([
      { species: "cat", documents: [expect.objectContaining({ id: "guide-cat" })] },
      { species: "general", documents: [expect.objectContaining({ id: "general-bilingual" })] },
    ]);
  });

  test("includes only published rules and care topics, sorted by sortOrder and grouped by species", async () => {
    const read = createPublicAdoptionPageReader({
      loadCopy: async () => initialAdoptionInstructionContent,
      adoptionRepository: {
        async listPublic() {
          return {
            fees: [],
            estates: [],
            rules: [
              {
                id: "rule-2",
                content: { "zh-HK": "規則二", en: "Rule two" },
                sortOrder: 1,
                isPublished: true,
              },
              {
                id: "rule-unpublished",
                content: { "zh-HK": "未發佈規則", en: "Unpublished rule" },
                sortOrder: 0,
                isPublished: false,
              },
              {
                id: "rule-1",
                content: { "zh-HK": "規則一", en: "Rule one" },
                sortOrder: 0,
                isPublished: true,
              },
            ],
            careTopics: [
              {
                id: "topic-dog-2",
                animalType: "dog" as const,
                label: { "zh-HK": "運動", en: "Exercise" },
                content: { "zh-HK": "運動指引", en: "Exercise guidance" },
                sortOrder: 1,
                isPublished: true,
              },
              {
                id: "topic-dog-1",
                animalType: "dog" as const,
                label: { "zh-HK": "餵食", en: "Feeding" },
                content: { "zh-HK": "餵食指引", en: "Feeding guidance" },
                sortOrder: 0,
                isPublished: true,
              },
              {
                id: "topic-cat-1",
                animalType: "cat" as const,
                label: { "zh-HK": "梳毛", en: "Grooming" },
                content: { "zh-HK": "梳毛指引", en: "Grooming guidance" },
                sortOrder: 0,
                isPublished: true,
              },
              {
                id: "topic-cat-unpublished",
                animalType: "cat" as const,
                label: { "zh-HK": "未發佈", en: "Unpublished" },
                content: { "zh-HK": "未發佈內容", en: "Unpublished content" },
                sortOrder: 1,
                isPublished: false,
              },
            ],
          };
        },
      },
      async loadGuides() {
        return [];
      },
    });

    const result = await read();

    expect(result.rules.map((rule) => rule.id)).toEqual(["rule-1", "rule-2"]);
    expect(result.careTopics.dog.map((topic) => topic.id)).toEqual(["topic-dog-1", "topic-dog-2"]);
    expect(result.careTopics.cat.map((topic) => topic.id)).toEqual(["topic-cat-1"]);
  });
});

test("public adoption page keeps the original database failure as the cause", async () => {
  const cause = Object.assign(new Error("private-record detail"), { code: "XX000" });
  const load = () => Promise.reject(cause);
  await expect(loadPublicAdoptionPage(load)).rejects.toMatchObject({ cause });
});
