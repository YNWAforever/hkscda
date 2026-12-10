import { estimatedAgeUnits, simpleEstimatedAge, type PublicAge } from "../../lib/animals/publicAge";

/**
 * Whether the estimated age typed in the animal form disagrees with the age a recorded birthday
 * implies. The public page always shows the birthday-derived age (`derivedPublicAge`, Hong Kong
 * time), so a typed estimate that says something else is silently ignored there; the form uses
 * this to warn staff inline instead of saving the mismatch without comment.
 *
 * An estimate agrees when it describes the same completed age in either unit: 18 months agrees
 * with a derived 1 year, and 0 years agrees with a derived 5 months. An empty estimate never
 * conflicts (the save derives one), and neither does a missing derived age (no valid past
 * birthday). Free text the form cannot parse (older records) conflicts unless it is literally the
 * derived text.
 */
export function ageEstimateConflictsWithBirthday(
  estimate: string | null | undefined,
  derived: PublicAge | null,
): boolean {
  const typed = estimate?.trim() ?? "";
  if (!derived || !typed) return false;
  const derivedParts = simpleEstimatedAge.exec(derived.zh);
  const typedParts = simpleEstimatedAge.exec(typed);
  if (!derivedParts || !typedParts) {
    return typed.replace(/\s+/g, "") !== derived.zh.replace(/\s+/g, "");
  }
  const derivedAmount = Number(derivedParts[1]);
  const typedAmount = Number(typedParts[1]);
  const typedInYears = typedParts[2] === estimatedAgeUnits.years;
  // Compare completed years when the derived age is in years, otherwise completed months.
  if (derivedParts[2] === estimatedAgeUnits.years) {
    const typedYears = typedInYears ? typedAmount : Math.floor(typedAmount / 12);
    return typedYears !== derivedAmount;
  }
  return typedInYears ? typedAmount !== 0 : typedAmount !== derivedAmount;
}
