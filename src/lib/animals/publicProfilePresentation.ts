import type { AnimalPublicProfile } from "../../types/animal";
import { parsePublicAnimalProfile } from "./publicProfile";
import { publicAgePresentation, publicDateStatus, type PublicAge } from "./publicAge";

/**
 * The saved draft as the public site would present it, shared by the admin saved-version preview
 * and the public projection's facts.
 *
 * The preview used to read the raw draft JSON and print `true`/`false` for neutering and the
 * stored age columns, while the public page derived the age from the birthday and rendered
 * bilingual labels. This module is the small shared surface that keeps the two honest: the same
 * unknown-age rule, the same future-birthday hiding, and the same value labels the public
 * `AnimalDetail` renders.
 *
 * Only allowlisted fields cross here, through the public reader, so a key the public page would
 * drop never shows up in a preview as if it were published.
 */

export type PublicProfileLine = {
  key: keyof AnimalPublicProfile;
  label: PublicAge;
  value: PublicAge;
};

export type PublicDraftPresentation = {
  age: PublicAge;
  /** The birthday the public page would show, or null when absent/hidden. */
  birthday: string | null;
  profile: PublicProfileLine[];
};

const PROFILE_LABELS: Record<keyof AnimalPublicProfile, PublicAge> = {
  code: { zh: "編號", en: "Reference number" },
  birthday: { zh: "出生日期", en: "Date of birth" },
  neutered: { zh: "絕育", en: "Neutered" },
  suitability: { zh: "領養經驗", en: "Adoption experience" },
  recordDate: { zh: "原始記錄日期", en: "Record date" },
  personality: { zh: "性格", en: "Personality" },
  health: { zh: "照顧與健康需要", en: "Care and health needs" },
  sponsorUse: { zh: "助養用途", en: "Sponsorship use" },
  recentProgress: { zh: "近況", en: "Recent progress" },
  story: { zh: "牠的故事", en: "Story" },
};

const LINE_ORDER: Array<keyof AnimalPublicProfile> = [
  "code",
  "birthday",
  "neutered",
  "suitability",
  "recordDate",
  "personality",
  "health",
  "sponsorUse",
  "recentProgress",
  "story",
];

function profileValue(key: keyof AnimalPublicProfile, value: unknown): PublicAge | null {
  if (value === null || value === undefined || value === "") return null;
  if (key === "neutered") {
    return value === true
      ? { zh: "已絕育", en: "Neutered" }
      : value === false
        ? { zh: "未絕育", en: "Not neutered" }
        : null;
  }
  if (key === "suitability") {
    return value === "newbie"
      ? { zh: "適合新手", en: "Suits first-time adopters" }
      : value === "experienced"
        ? { zh: "適合有經驗人士", en: "Suits experienced adopters" }
        : null;
  }
  return typeof value === "string" ? { zh: value, en: value } : null;
}

/**
 * The public presentation of a draft body (`preview`/`saved` command payload). The clock is a
 * parameter so the preview can be pinned in tests.
 */
export function publicDraftPresentation(
  body: Record<string, unknown>,
  now: () => Date = () => new Date(),
): PublicDraftPresentation {
  const profile = parsePublicAnimalProfile(body.public_profile);
  const age = publicAgePresentation({
    birthday: profile.birthday,
    age: typeof body.age === "string" ? body.age : null,
    age_en: typeof body.age_en === "string" ? body.age_en : null,
    now,
  });
  // The public projection hides a future birthday; the preview must not show it either.
  const birthday =
    profile.birthday && publicDateStatus(profile.birthday, now) === "valid"
      ? profile.birthday
      : null;

  const lines: PublicProfileLine[] = [];
  for (const key of LINE_ORDER) {
    if (key === "birthday") {
      if (birthday)
        lines.push({ key, label: PROFILE_LABELS[key], value: { zh: birthday, en: birthday } });
      continue;
    }
    const value = profileValue(key, profile[key]);
    if (value) lines.push({ key, label: PROFILE_LABELS[key], value });
  }

  return { age, birthday, profile: lines };
}
