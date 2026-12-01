import type { AdminLanguage } from "../admin/language";
import type { AnimalPublicProfile } from "../../types/animal";
import { publicDateStatus } from "./publicAge";
import { parsePublicAnimalProfile } from "./publicProfile";

/**
 * Writer side of `animals.public_profile`.
 *
 * The allowlisted fields are the only animal facts the public site
 * renders -- reference number, birthday, neutered, suitability, record date,
 * personality, care needs and story -- and until now none of them could be
 * edited anywhere in the admin. Staff could change a name and a photo and
 * nothing else, so "edit one animal and the public site shows its personality
 * and story" was not achievable at all.
 *
 * The same rules are enforced in three places: the database CHECK constraint
 * `animals_public_profile_valid` (migration 20260906181657), the reader
 * `parsePublicAnimalProfile`, and this writer. Rather than spell the regexes
 * out a third time and let them drift, a candidate is validated by running it
 * through the READER and checking nothing came back null. That makes
 * writer/reader agreement true by construction: a value this function accepts
 * is, by definition, a value the public page will render. The alternative
 * failure mode is the nasty one -- staff save a sentence, the save succeeds,
 * and the reader quietly strips it, so the field stays blank in public with no
 * indication why.
 *
 * The database remains the authority. This runs in the browser and is a
 * courtesy that produces a usable error instead of a constraint violation.
 */

export type PublicProfileFields = {
  code: string;
  birthday: string;
  neutered: "" | "yes" | "no";
  suitability: "" | "newbie" | "experienced";
  recordDate: string;
  personality: string;
  health: string;
  sponsorUse: string;
  recentProgress: string;
  story: string;
};

export const EMPTY_PUBLIC_PROFILE_FIELDS: PublicProfileFields = {
  code: "",
  birthday: "",
  neutered: "",
  suitability: "",
  recordDate: "",
  personality: "",
  health: "",
  sponsorUse: "",
  recentProgress: "",
  story: "",
};

export type PublicProfileBuildResult =
  | { ok: true; profile: Record<string, string | boolean> }
  | {
      ok: false;
      rejected: (keyof PublicProfileFields)[];
      errors: PublicProfileIssue[];
    };

/**
 * Why a field was rejected, so the editor can say what to fix instead of listing every rule on
 * the public profile section. `buildPublicProfile` used to report only the field names, which
 * turned a 8,001-character story into "no web addresses, email addresses, phone numbers or < >
 * symbols" - true but useless when the actual problem is one extra character.
 */
export type PublicProfileIssue =
  | {
      field: keyof PublicProfileFields;
      reason: "tooLong";
      limit: number;
      length: number;
    }
  | { field: keyof PublicProfileFields; reason: "contactDetails" }
  | { field: keyof PublicProfileFields; reason: "invalidDate" }
  | { field: keyof PublicProfileFields; reason: "futureDate" }
  | { field: keyof PublicProfileFields; reason: "invalidReference" }
  | { field: keyof PublicProfileFields; reason: "invalidText" };

/** The reader's text rule, split so the writer can name the failing half. */
const CONTACT_DETAILS = /[<>@]|https?:\/\/|www\./i;
const PHONE_LIKE = /[+\d][\d ()-]{6,}\d/;
const REFERENCE_CODE = /^[A-Za-z0-9][A-Za-z0-9 _()./-]{0,63}$/;

const TEXT_FIELD_LIMITS: Array<[keyof PublicProfileFields, number]> = [
  ["personality", 1000],
  ["health", 2000],
  ["sponsorUse", 2000],
  ["recentProgress", 2000],
  ["story", 8000],
];

export type PublicProfileValidationOptions = { now?: () => Date };

/**
 * Reports every field the public reader would refuse, with a usable reason.
 *
 * The rules mirror `parsePublicAnimalProfile` field by field, including the rule that a date in
 * prose is not a phone number. A birthday in the future is refused here: the public projection
 * would hide it and show an unknown age, which is never what staff intended when they typed it.
 * Existing stored rows still load; they are only reported when someone saves.
 */
export function validatePublicProfile(
  fields: PublicProfileFields,
  options: PublicProfileValidationOptions = {},
): PublicProfileIssue[] {
  const issues: PublicProfileIssue[] = [];
  const text = (value: string) => value.trim();

  const code = text(fields.code);
  if (code && !REFERENCE_CODE.test(code)) {
    issues.push({ field: "code", reason: "invalidReference" });
  }

  for (const field of ["birthday", "recordDate"] as const) {
    const value = text(fields[field]);
    if (!value) continue;
    const status = publicDateStatus(value, options.now);
    if (status === "invalid") issues.push({ field, reason: "invalidDate" });
    else if (status === "future") issues.push({ field, reason: "futureDate" });
  }

  for (const [field, limit] of TEXT_FIELD_LIMITS) {
    const value = text(fields[field]);
    if (!value) continue;
    if (value.length > limit) {
      issues.push({ field, reason: "tooLong", limit, length: value.length });
      continue;
    }
    const contactCheck = value.replace(/\b\d{4}-\d{2}-\d{2}\b/g, "");
    if (CONTACT_DETAILS.test(value) || PHONE_LIKE.test(contactCheck)) {
      issues.push({ field, reason: "contactDetails" });
    }
  }

  return issues;
}

/** Loads an existing stored profile back into editable form values. */
export function toPublicProfileFields(
  profile: AnimalPublicProfile | null | undefined,
): PublicProfileFields {
  const parsed = parsePublicAnimalProfile(profile ?? {});
  return {
    code: parsed.code ?? "",
    birthday: parsed.birthday ?? "",
    neutered: parsed.neutered === true ? "yes" : parsed.neutered === false ? "no" : "",
    suitability: parsed.suitability ?? "",
    recordDate: parsed.recordDate ?? "",
    personality: parsed.personality ?? "",
    health: parsed.health ?? "",
    sponsorUse: parsed.sponsorUse ?? "",
    recentProgress: parsed.recentProgress ?? "",
    story: parsed.story ?? "",
  };
}

/**
 * Builds the jsonb payload, or reports which fields the public reader would
 * refuse and why.
 *
 * Blank fields are omitted rather than written as null. The CHECK constraint
 * accepts either, and omitting keeps the stored object to what was actually
 * recorded instead of empty keys.
 */
export function buildPublicProfile(
  fields: PublicProfileFields,
  options: PublicProfileValidationOptions = {},
): PublicProfileBuildResult {
  const issues = validatePublicProfile(fields, options);
  if (issues.length > 0) {
    return {
      ok: false,
      rejected: [...new Set(issues.map((issue) => issue.field))],
      errors: issues,
    };
  }

  const candidate: Record<string, string | boolean> = {};
  const text = (value: string) => value.trim();

  if (text(fields.code)) candidate.code = text(fields.code);
  if (text(fields.birthday)) candidate.birthday = text(fields.birthday);
  if (fields.neutered) candidate.neutered = fields.neutered === "yes";
  if (fields.suitability) candidate.suitability = fields.suitability;
  if (text(fields.recordDate)) candidate.recordDate = text(fields.recordDate);
  if (text(fields.personality)) candidate.personality = text(fields.personality);
  if (text(fields.health)) candidate.health = text(fields.health);
  if (text(fields.sponsorUse)) candidate.sponsorUse = text(fields.sponsorUse);
  if (text(fields.recentProgress)) candidate.recentProgress = text(fields.recentProgress);
  if (text(fields.story)) candidate.story = text(fields.story);

  // The reader remains the final authority: if the two ever disagree, refuse the save rather
  // than write a value the public page silently strips.
  const parsed = parsePublicAnimalProfile(candidate);
  const rejected = (Object.keys(candidate) as (keyof PublicProfileFields)[]).filter(
    (key) => parsed[key as keyof AnimalPublicProfile] === null,
  );
  if (rejected.length > 0) {
    return {
      ok: false,
      rejected,
      errors: rejected.map((field) => ({ field, reason: "invalidText" }) as PublicProfileIssue),
    };
  }
  return { ok: true, profile: candidate };
}

/**
 * Field labels for the rejection message and the saved-version preview, keyed by field.
 * Chinese is the product's primary language and the default.
 */
const PUBLIC_PROFILE_LABELS: Record<keyof PublicProfileFields, Record<AdminLanguage, string>> = {
  code: { zh: "編號", en: "Reference number" },
  birthday: { zh: "出生日期", en: "Date of birth" },
  neutered: { zh: "絕育狀態", en: "Neutered status" },
  suitability: { zh: "適合的領養者", en: "Suitable adopter" },
  recordDate: { zh: "記錄日期", en: "Record date" },
  personality: { zh: "性格", en: "Personality" },
  health: { zh: "照顧與健康需要", en: "Care and health needs" },
  sponsorUse: { zh: "助養用途", en: "Sponsorship use" },
  recentProgress: { zh: "近況", en: "Recent progress" },
  story: { zh: "牠的故事", en: "Story" },
};

/** The label of one public profile field in the admin's language (Chinese by default). */
export function publicProfileLabel(
  key: keyof PublicProfileFields,
  language: AdminLanguage = "zh",
): string {
  return PUBLIC_PROFILE_LABELS[key][language];
}

/** Whether `key` names a public profile field, for keys that arrive from stored JSON. */
export function isPublicProfileField(key: string): key is keyof PublicProfileFields {
  return Object.hasOwn(PUBLIC_PROFILE_LABELS, key);
}
