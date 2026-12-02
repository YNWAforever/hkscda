import { describe, expect, test } from "bun:test";

import type { AdoptionRuleContent, CareTopic } from "../../../lib/adoptionInformation/types";
import type { CareTopicDraft } from "./CareTopicsManagement";
import type { RuleDraft } from "./AdoptionRulesManagement";
import {
  careTopicDraftDirty,
  estateDraftDirty,
  feeDraftDirty,
  NEW_ESTATE_FIELDS,
  ruleDraftDirty,
  withDirtyKey,
} from "./adoptionDraftGuards";

const fee = { itemName: "一般狗隻", priceHkd: "HK$1,500" };

const rule: AdoptionRuleContent = {
  id: "r0000000-0000-4000-8000-000000000001",
  content: { "zh-HK": "須年滿十八歲", en: "Must be 18 or older" },
  sortOrder: 0,
  isPublished: true,
};

const topic: CareTopic = {
  id: "c0000000-0000-4000-8000-000000000001",
  animalType: "dog",
  label: { "zh-HK": "散步", en: "Walking" },
  content: { "zh-HK": "每日散步", en: "Walk daily" },
  sortOrder: 0,
  isPublished: true,
};

function ruleDraft(overrides: Partial<RuleDraft> = {}): RuleDraft {
  return {
    id: rule.id,
    contentZh: rule.content["zh-HK"],
    contentEn: rule.content.en,
    sortOrder: rule.sortOrder,
    isPublished: rule.isPublished,
    ...overrides,
  };
}

function topicDraft(overrides: Partial<CareTopicDraft> = {}): CareTopicDraft {
  return {
    id: topic.id,
    animalType: topic.animalType,
    labelZh: topic.label["zh-HK"],
    labelEn: topic.label.en,
    contentZh: topic.content["zh-HK"],
    contentEn: topic.content.en,
    sortOrder: topic.sortOrder,
    isPublished: topic.isPublished,
    ...overrides,
  };
}

const savedEstate = {
  estateName: "美孚新邨",
  district: "荔枝角",
  notes: null,
  sortOrder: 0,
};

describe("adoptionDraftGuards", () => {
  test("fee editor is clean until a field differs and clean again after reverting", () => {
    expect(feeDraftDirty({ ...fee }, fee)).toBe(false);
    expect(feeDraftDirty({ ...fee, priceHkd: "HK$9,999" }, fee)).toBe(true);
    expect(feeDraftDirty({ ...fee, priceHkd: "HK$9,999" }, { ...fee })).toBe(true);
    expect(feeDraftDirty({ ...fee }, { ...fee })).toBe(false);
  });

  test("a new estate is clean while empty and dirty once anything is typed", () => {
    expect(estateDraftDirty(NEW_ESTATE_FIELDS, null)).toBe(false);
    expect(estateDraftDirty({ ...NEW_ESTATE_FIELDS, estateName: "測試屋苑" }, null)).toBe(true);
    expect(estateDraftDirty({ ...NEW_ESTATE_FIELDS, notes: "備註" }, null)).toBe(true);
    expect(estateDraftDirty({ ...NEW_ESTATE_FIELDS, sortOrder: 2 }, null)).toBe(true);
  });

  test("an existing estate is clean at its saved values and dirty after a change", () => {
    expect(estateDraftDirty(savedEstate, savedEstate)).toBe(false);
    expect(estateDraftDirty({ ...savedEstate, district: "南區" }, savedEstate)).toBe(true);
    expect(
      estateDraftDirty({ ...savedEstate, notes: "需預約" }, { ...savedEstate, notes: "需預約" }),
    ).toBe(false);
    expect(estateDraftDirty({ ...savedEstate, district: "南區" }, null)).toBe(true);
  });

  test("rule drafts are clean when empty, dirty once typed, and compare against the saved rule", () => {
    const empty: RuleDraft = {
      contentZh: "",
      contentEn: "",
      sortOrder: 0,
      isPublished: true,
    };
    expect(ruleDraftDirty(null, [rule])).toBe(false);
    expect(ruleDraftDirty(empty, [rule])).toBe(false);
    expect(ruleDraftDirty({ ...empty, contentZh: "規則" }, [rule])).toBe(true);
    expect(ruleDraftDirty(ruleDraft(), [rule])).toBe(false);
    expect(ruleDraftDirty(ruleDraft({ contentEn: "Changed" }), [rule])).toBe(true);
    expect(ruleDraftDirty(ruleDraft({ isPublished: false }), [rule])).toBe(true);
    expect(ruleDraftDirty(ruleDraft({ id: "missing", contentZh: "規則" }), [rule])).toBe(true);
  });

  test("care-topic drafts are clean when empty, dirty once typed, and compare against the saved row", () => {
    const empty: CareTopicDraft = {
      animalType: "cat",
      labelZh: "",
      labelEn: "",
      contentZh: "",
      contentEn: "",
      sortOrder: 0,
      isPublished: true,
    };
    expect(careTopicDraftDirty(null, [topic])).toBe(false);
    expect(careTopicDraftDirty(empty, [topic])).toBe(false);
    expect(careTopicDraftDirty({ ...empty, labelZh: "散步" }, [topic])).toBe(true);
    expect(careTopicDraftDirty({ ...empty, contentEn: "Walk daily" }, [topic])).toBe(true);
    expect(careTopicDraftDirty(topicDraft(), [topic])).toBe(false);
    expect(careTopicDraftDirty(topicDraft({ animalType: "cat" }), [topic])).toBe(true);
    expect(careTopicDraftDirty(topicDraft({ contentZh: "新內容" }), [topic])).toBe(true);
    expect(careTopicDraftDirty(topicDraft({ id: "missing", contentZh: "新內容" }), [topic])).toBe(
      true,
    );
  });

  test("withDirtyKey keeps the set identity when the state does not change", () => {
    const empty: ReadonlySet<string> = new Set();
    expect(withDirtyKey(empty, "a", false)).toBe(empty);
    const one = withDirtyKey(empty, "a", true);
    expect(one.has("a")).toBe(true);
    expect(withDirtyKey(one, "a", true)).toBe(one);
    const cleared = withDirtyKey(one, "a", false);
    expect(cleared.has("a")).toBe(false);
    expect(withDirtyKey(empty, "a", true)).not.toBe(empty);
  });
});
