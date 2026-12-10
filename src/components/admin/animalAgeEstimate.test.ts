import { describe, expect, test } from "bun:test";
import { derivedPublicAge } from "../../lib/animals/publicAge";
import { ageEstimateConflictsWithBirthday } from "./animalAgeEstimate";
import { animalProfileCopy } from "./animalProfileCopy";

// 2026-12-10 09:00 in Hong Kong (01:00 UTC).
const now = () => new Date("2026-12-10T01:00:00Z");
const derived = (birthday: string) => derivedPublicAge(birthday, now);

describe("ageEstimateConflictsWithBirthday", () => {
  test("never conflicts without a birthday-derived age or without a typed estimate", () => {
    expect(ageEstimateConflictsWithBirthday("3歲", null)).toBe(false);
    expect(ageEstimateConflictsWithBirthday("", derived("2024-01-01"))).toBe(false);
    expect(ageEstimateConflictsWithBirthday("   ", derived("2024-01-01"))).toBe(false);
    expect(ageEstimateConflictsWithBirthday(undefined, derived("2024-01-01"))).toBe(false);
  });

  test("agrees when the estimate states the same age as the birthday", () => {
    // Born 2026-06-10: six completed months.
    expect(ageEstimateConflictsWithBirthday("6個月", derived("2026-06-10"))).toBe(false);
    expect(ageEstimateConflictsWithBirthday("6 個月", derived("2026-06-10"))).toBe(false);
    expect(ageEstimateConflictsWithBirthday("0歲", derived("2026-06-10"))).toBe(false);
    // Born 2024-12-10: two completed years, i.e. 24-35 months.
    expect(ageEstimateConflictsWithBirthday("2歲", derived("2024-12-10"))).toBe(false);
    expect(ageEstimateConflictsWithBirthday("30個月", derived("2024-12-10"))).toBe(false);
  });

  test("conflicts when the estimate states a different age", () => {
    expect(ageEstimateConflictsWithBirthday("3歲", derived("2026-06-10"))).toBe(true);
    expect(ageEstimateConflictsWithBirthday("7個月", derived("2026-06-10"))).toBe(true);
    expect(ageEstimateConflictsWithBirthday("3歲", derived("2024-12-10"))).toBe(true);
    expect(ageEstimateConflictsWithBirthday("12個月", derived("2024-12-10"))).toBe(true);
  });

  test("uses Hong Kong dates: the age changes at Hong Kong midnight", () => {
    // 2026-12-09 16:30 UTC is already 2026-12-10 in Hong Kong, the second birthday.
    const lateUtc = () => new Date("2026-12-09T16:30:00Z");
    expect(ageEstimateConflictsWithBirthday("2歲", derivedPublicAge("2024-12-10", lateUtc))).toBe(
      false,
    );
  });

  test("the conflict warning names both ages in each language", () => {
    expect(animalProfileCopy.zh.age.conflict("3歲", "6 個月")).toContain("估計年齡（3歲）");
    expect(animalProfileCopy.zh.age.conflict("3歲", "6 個月")).toContain("6 個月");
    const en = animalProfileCopy.en.age.conflict("3 years old", "6 months old");
    expect(en).toContain("(3 years old)");
    expect(en).toContain("shows 6 months old");
    expect(en).not.toMatch(/[㐀-鿿]/);
  });

  test("older free-text estimates conflict unless they are the derived text", () => {
    expect(ageEstimateConflictsWithBirthday("約兩歲", derived("2024-12-10"))).toBe(true);
    expect(ageEstimateConflictsWithBirthday("2 歲", derived("2024-12-10"))).toBe(false);
  });
});
