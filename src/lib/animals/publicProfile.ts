import type { Animal, AnimalPublicProfile } from "../../types/animal";
import { jointAdoptionPartnerId } from "../publicAdoption/jointAdoption";
import { publicAgePresentation, publicDateStatus, UNKNOWN_PUBLIC_AGE } from "./publicAge";

function removeLegacyJointAdoptionText(text: string | null | undefined) {
  return text?.replace(/\s*[，,；;。]?\s*需與[^，,；;。\n]+一對領養[。]?/g, "").trim() || null;
}

function validDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
    ? value
    : null;
}

function publicText(value: unknown, limit: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  const contactCheck = text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, "");
  if (
    !text ||
    text.length > limit ||
    /[<>@]|https?:\/\/|www\./i.test(text) ||
    /[+\d][\d ()-]{6,}\d/.test(contactCheck)
  )
    return null;
  return text;
}

/** Only reviewed public fields cross the public reader boundary. */
export function parsePublicAnimalProfile(value: unknown): AnimalPublicProfile {
  const input =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const code = typeof input.code === "string" ? input.code.trim() : "";
  return {
    code: /^[A-Za-z0-9][A-Za-z0-9 _()./-]{0,63}$/.test(code) ? code : null,
    birthday: validDate(input.birthday),
    neutered: typeof input.neutered === "boolean" ? input.neutered : null,
    suitability:
      input.suitability === "newbie" || input.suitability === "experienced"
        ? input.suitability
        : null,
    personality: publicText(input.personality, 1000),
    health: publicText(input.health, 2000),
    sponsorUse: publicText(input.sponsorUse, 2000),
    recentProgress: publicText(input.recentProgress, 2000),
    story: publicText(input.story, 8000),
    recordDate: validDate(input.recordDate),
  };
}

export function projectPublicAnimal(animal: Animal, now = () => new Date()): Animal {
  const profile = parsePublicAnimalProfile(animal.public_profile);
  const requiresJointAdoption = animal.type === "cat" && Boolean(jointAdoptionPartnerId(animal.id));
  if (requiresJointAdoption) {
    profile.personality = removeLegacyJointAdoptionText(profile.personality);
    profile.health = removeLegacyJointAdoptionText(profile.health);
    profile.story = removeLegacyJointAdoptionText(profile.story);
  }
  // A future birthday is a data-entry typo: hide it and show an unknown age rather than a
  // negative one. The same rule must hold in the admin preview (publicDraftPresentation).
  const futureBirthday = Boolean(
    profile.birthday && publicDateStatus(profile.birthday, now) === "future",
  );
  if (futureBirthday) profile.birthday = null;
  // One canonical age calculation for the public projection and the admin preview. A recorded
  // birthday wins; without one the manually entered columns are shown as recorded.
  const age = futureBirthday
    ? UNKNOWN_PUBLIC_AGE
    : publicAgePresentation({
        birthday: profile.birthday,
        age: animal.age,
        age_en: animal.age_en,
        now,
      });
  return {
    id: animal.id,
    type: animal.type,
    name: animal.name,
    name_en: animal.name_en,
    gender: animal.gender,
    age: age.zh,
    age_en: age.en,
    description: requiresJointAdoption
      ? removeLegacyJointAdoptionText(animal.description)
      : animal.description,
    description_en: animal.description_en,
    notes: null,
    notes_en: null,
    status: animal.status,
    adoption_eligible: animal.adoption_eligible,
    sponsorship_eligible: animal.sponsorship_eligible,
    retired_at: animal.retired_at,
    publication_state: animal.publication_state,
    image_url: animal.image_url,
    image_focal_x: animal.image_focal_x ?? 50,
    image_focal_y: animal.image_focal_y ?? 50,
    ...(animal.image_card_framing ? { image_card_framing: animal.image_card_framing } : {}),
    gallery: (animal.gallery ?? [])
      .filter((item) => item.review_status === "approved" && Boolean(item.url))
      .sort((a, b) => a.sort_order - b.sort_order),
    created_at: animal.created_at,
    updated_at: animal.updated_at,
    public_profile: profile,
  };
}
