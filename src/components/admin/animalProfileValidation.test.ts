import { describe, expect, test } from "bun:test";

import type { PublicProfileIssue } from "../../lib/animals/publicProfileInput";
import { animalProfileCopy } from "./animalProfileCopy";
import { findChineseRuns } from "./i18n/testing";
import { publicProfileErrorMessages, publicProfileFieldId } from "./animalProfileValidation";

const tooLongStory: PublicProfileIssue = {
  field: "story",
  reason: "tooLong",
  limit: 8000,
  length: 8001,
};

describe("publicProfileErrorMessages", () => {
  test("names the field and the actual problem in both languages", () => {
    expect(publicProfileErrorMessages([tooLongStory], "zh")).toEqual({
      fieldErrors: { story: "牠的故事最多 8000 字（目前 8001 字）。" },
      summary: "公開資料有 1 個欄位需要修正，請按指示修改後再儲存。",
    });
    expect(publicProfileErrorMessages([tooLongStory], "en")).toEqual({
      fieldErrors: { story: "Story is limited to 8000 characters (currently 8001)." },
      summary: "Public information has 1 field to fix. Follow each message, then save again.",
    });
  });

  test("keeps one message per field and reports how many fields need fixing", () => {
    const issues: PublicProfileIssue[] = [
      { field: "birthday", reason: "futureDate" },
      { field: "birthday", reason: "invalidDate" },
      { field: "story", reason: "contactDetails" },
    ];
    const result = publicProfileErrorMessages(issues, "en");
    expect(Object.keys(result.fieldErrors)).toEqual(["birthday", "story"]);
    expect(result.fieldErrors.birthday).toBe("Date of birth cannot be later than today.");
    expect(result.fieldErrors.story).toBe(
      "Story cannot contain web addresses, email addresses, phone numbers or < > symbols.",
    );
    expect(result.summary).toContain("2 fields");
  });

  test("maps each reason to the sentence staff can act on", () => {
    const cases: Array<[PublicProfileIssue, string]> = [
      [{ field: "code", reason: "invalidReference" }, "Reference number is not valid."],
      [{ field: "recordDate", reason: "invalidDate" }, "Record date is not a valid date."],
      [{ field: "personality", reason: "contactDetails" }, "Personality cannot contain"],
      [{ field: "health", reason: "invalidText" }, "Care and health needs breaks"],
    ];
    for (const [issue, text] of cases) {
      expect(publicProfileErrorMessages([issue], "en").fieldErrors[issue.field]).toContain(text);
    }
  });

  test("the English copy carries no Chinese", () => {
    const copy = animalProfileCopy.en;
    const messages = [
      copy.errors.summary(1),
      copy.errors.summary(2),
      copy.errors.tooLong("Story", 8000, 8001),
      copy.errors.contactDetails("Story"),
      copy.errors.invalidDate("Date of birth"),
      copy.errors.futureDate("Date of birth"),
      copy.errors.invalidReference("Reference number"),
      copy.errors.invalidText("Story"),
      copy.age.required,
      copy.age.derived("6 years old"),
    ];
    for (const message of messages) expect(findChineseRuns(message), message).toEqual([]);
  });

  test("every public-profile field has a focusable control id, unique and matching the form", () => {
    const fields = [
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
    ] as const;
    const ids = fields.map((field) => publicProfileFieldId(field));
    expect(new Set(ids).size).toBe(fields.length);
    for (const id of ids) expect(id).toMatch(/^profile-[a-z-]+$/);
  });
});

describe("the derived-age hint", () => {
  test("says the age came from the birthday, in the active language", () => {
    expect(animalProfileCopy.zh.age.derived("6 歲")).toBe("按出生日期計算：6 歲");
    expect(animalProfileCopy.en.age.derived("6 years old")).toBe(
      "Worked out from the date of birth: 6 years old",
    );
    expect(animalProfileCopy.en.age.required).toContain("date of birth");
  });
});
