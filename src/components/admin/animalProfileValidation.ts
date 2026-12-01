import {
  publicProfileLabel,
  type PublicProfileFields,
  type PublicProfileIssue,
} from "../../lib/animals/publicProfileInput";
import { animalProfileCopy } from "./animalProfileCopy";
import type { AdminLanguage } from "./i18n/copy";

type AnimalProfileCopy = (typeof animalProfileCopy)["zh"];

/** Localized messages keyed by the public-profile field that failed, for rendering under it. */
export type PublicProfileFieldErrors = Partial<Record<keyof PublicProfileFields, string>>;

function issueMessage(copy: AnimalProfileCopy, issue: PublicProfileIssue, label: string): string {
  switch (issue.reason) {
    case "tooLong":
      return copy.errors.tooLong(label, issue.limit, issue.length);
    case "contactDetails":
      return copy.errors.contactDetails(label);
    case "invalidDate":
      return copy.errors.invalidDate(label);
    case "futureDate":
      return copy.errors.futureDate(label);
    case "invalidReference":
      return copy.errors.invalidReference(label);
    case "invalidText":
      return copy.errors.invalidText(label);
  }
}

/**
 * Keep the label and the reason together so staff can identify each field that needs attention
 * when the public information section opens.
 */
export function publicProfileErrorMessages(
  issues: PublicProfileIssue[],
  language: AdminLanguage,
): { fieldErrors: PublicProfileFieldErrors; summary: string } {
  const copy = animalProfileCopy[language];
  const fieldErrors: PublicProfileFieldErrors = {};
  for (const issue of issues) {
    if (fieldErrors[issue.field]) continue;
    fieldErrors[issue.field] = issueMessage(copy, issue, publicProfileLabel(issue.field, language));
  }
  return { fieldErrors, summary: copy.errors.summary(Object.keys(fieldErrors).length) };
}

/** The DOM id of the editable control for a public-profile field (used for focus). */
export function publicProfileFieldId(field: keyof PublicProfileFields): string {
  const ids: Record<keyof PublicProfileFields, string> = {
    code: "profile-code",
    birthday: "profile-birthday",
    neutered: "profile-neutered",
    suitability: "profile-suitability",
    recordDate: "profile-record-date",
    personality: "profile-personality",
    health: "profile-health",
    sponsorUse: "profile-sponsor-use",
    recentProgress: "profile-recent-progress",
    story: "profile-story",
  };
  return ids[field];
}
