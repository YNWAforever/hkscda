import { describe, expect, test } from "bun:test";

import { publicDraftPresentation } from "./publicProfilePresentation";

const now = () => new Date("2026-09-06T16:00:00Z"); // 2026-09-07 in Hong Kong

describe("publicDraftPresentation", () => {
  test("derives the age the public page shows and fills the English side", () => {
    const result = publicDraftPresentation(
      {
        age: "2 years at intake",
        age_en: "2 years at intake",
        public_profile: { birthday: "2020-01-10" },
      },
      now,
    );
    expect(result.age).toEqual({ zh: "6 歲", en: "6 years old" });
    expect(result.birthday).toBe("2020-01-10");
    expect(result.profile).toEqual([
      {
        key: "birthday",
        label: { zh: "出生日期", en: "Date of birth" },
        value: { zh: "2020-01-10", en: "2020-01-10" },
      },
    ]);
  });

  test("future birthdays are hidden and the age is unknown, as on the public page", () => {
    const result = publicDraftPresentation(
      { age: "3 歲", public_profile: { birthday: "2027-01-01" } },
      now,
    );
    expect(result.age).toEqual({ zh: "不詳", en: "Unknown" });
    expect(result.birthday).toBeNull();
    expect(result.profile).toEqual([]);
  });

  test("manual ages survive when there is no birthday", () => {
    const result = publicDraftPresentation({ age: "2 歲", age_en: "2 years" }, now);
    expect(result.age).toEqual({ zh: "2 歲", en: "2 years" });
  });

  test("shows the public labels and localized values instead of raw JSON", () => {
    const result = publicDraftPresentation(
      {
        public_profile: {
          code: "C807",
          neutered: false,
          suitability: "newbie",
          recordDate: "2026-01-09",
          personality: "親人",
          story: "被救起",
          other: "not a public field",
          blank: "",
        },
      },
      now,
    );
    const byKey = new Map(result.profile.map((line) => [line.key as string, line]));
    expect(byKey.get("neutered")).toEqual({
      key: "neutered",
      label: { zh: "絕育", en: "Neutered" },
      value: { zh: "未絕育", en: "Not neutered" },
    });
    expect(byKey.get("suitability")?.value).toEqual({
      zh: "適合新手",
      en: "Suits first-time adopters",
    });
    expect(byKey.get("code")?.value).toEqual({ zh: "C807", en: "C807" });
    expect(byKey.get("personality")?.value).toEqual({ zh: "親人", en: "親人" });
    // Keys the public reader would drop never appear as if they were published.
    expect(byKey.has("other")).toBe(false);
    expect(byKey.has("blank")).toBe(false);
  });

  test("drops contact details and oversized text exactly like the public reader", () => {
    const result = publicDraftPresentation(
      {
        public_profile: {
          health: "致電 9123 4567",
          story: "x".repeat(8001),
          personality: "親人",
        },
      },
      now,
    );
    expect(result.profile.map((line) => line.key)).toEqual(["personality"]);
  });
});
