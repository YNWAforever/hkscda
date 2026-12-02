import type {
  AdoptionFee,
  AdoptionRuleContent,
  CareTopic,
  DogFriendlyEstate,
} from "../../../lib/adoptionInformation/types";
import type { CareTopicDraft } from "./CareTopicsManagement";
import type { RuleDraft } from "./AdoptionRulesManagement";

/** The fee row fields the editor can change. */
export type FeeDraftFields = Pick<AdoptionFee, "itemName" | "priceHkd">;

/** What the estate editor can change; a new estate starts at these defaults. */
export type EstateDraftFields = Pick<
  DogFriendlyEstate,
  "estateName" | "district" | "notes" | "sortOrder"
>;

export const NEW_ESTATE_FIELDS: EstateDraftFields = {
  estateName: "",
  district: "",
  notes: null,
  sortOrder: 0,
};

/** True when the fee editor holds a change the server has not saved yet. */
export function feeDraftDirty(draft: FeeDraftFields, saved: FeeDraftFields): boolean {
  return draft.itemName !== saved.itemName || draft.priceHkd !== saved.priceHkd;
}

/**
 * True when the estate editor holds a change worth guarding. A brand-new estate is dirty once the
 * operator has typed any field; an existing estate is dirty once a field differs from the row.
 */
export function estateDraftDirty(
  draft: EstateDraftFields,
  saved: EstateDraftFields | null,
): boolean {
  if (saved) {
    return (
      draft.estateName !== saved.estateName ||
      draft.district !== saved.district ||
      (draft.notes ?? "") !== (saved.notes ?? "") ||
      draft.sortOrder !== saved.sortOrder
    );
  }
  return (
    draft.estateName.trim() !== "" ||
    draft.district.trim() !== "" ||
    (draft.notes ?? "").trim() !== "" ||
    draft.sortOrder !== 0
  );
}

/**
 * True when the rule form holds work worth guarding. A new rule counts as dirty once either
 * language has text; an existing rule once a field differs from the loaded row.
 */
export function ruleDraftDirty(draft: RuleDraft | null, rules: AdoptionRuleContent[]): boolean {
  if (!draft) return false;
  const saved = draft.id ? rules.find((rule) => rule.id === draft.id) : undefined;
  if (!saved) {
    return draft.contentZh.trim() !== "" || draft.contentEn.trim() !== "";
  }
  return (
    draft.contentZh !== saved.content["zh-HK"] ||
    draft.contentEn !== saved.content.en ||
    draft.sortOrder !== saved.sortOrder ||
    draft.isPublished !== saved.isPublished
  );
}

/**
 * True when the care-topic form holds work worth guarding. A new topic counts as dirty once a
 * label or either language body has text; an existing topic once a field differs from the row.
 */
export function careTopicDraftDirty(draft: CareTopicDraft | null, topics: CareTopic[]): boolean {
  if (!draft) return false;
  const saved = draft.id ? topics.find((topic) => topic.id === draft.id) : undefined;
  if (!saved) {
    return (
      draft.labelZh.trim() !== "" ||
      draft.labelEn.trim() !== "" ||
      draft.contentZh.trim() !== "" ||
      draft.contentEn.trim() !== ""
    );
  }
  return (
    draft.animalType !== saved.animalType ||
    draft.labelZh !== saved.label["zh-HK"] ||
    draft.labelEn !== saved.label.en ||
    draft.contentZh !== saved.content["zh-HK"] ||
    draft.contentEn !== saved.content.en ||
    draft.sortOrder !== saved.sortOrder ||
    draft.isPublished !== saved.isPublished
  );
}

/** Adds or removes `key` from a dirty-key set, returning the same set when nothing changes. */
export function withDirtyKey(
  current: ReadonlySet<string>,
  key: string,
  dirty: boolean,
): ReadonlySet<string> {
  if (current.has(key) === dirty) return current;
  const next = new Set(current);
  if (dirty) next.add(key);
  else next.delete(key);
  return next;
}
