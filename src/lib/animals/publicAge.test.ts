import { describe, expect, test } from "bun:test";

import {
  derivedPublicAge,
  isValidPublicDate,
  publicAgePresentation,
  publicDateStatus,
} from "./publicAge";

// 2026-09-07 00:00 in Hong Kong is 2026-09-06 16:00 UTC.
const hongKongMorning = () => new Date("2026-09-06T16:00:00Z");
const hongKongLateNight = () => new Date("2026-09-06T15:00:00Z"); // 2026-09-06 23:00 HK

describe("publicDateStatus", () => {
  test("uses the Hong Kong calendar date, not the UTC one", () => {
    expect(publicDateStatus("2026-09-06", hongKongMorning)).toBe("valid");
    expect(publicDateStatus("2026-09-07", hongKongMorning)).toBe("valid");
    expect(publicDateStatus("2026-09-08", hongKongMorning)).toBe("future");
    // One hour earlier it is still 2026-09-06 in Hong Kong, so the 7th is future.
    expect(publicDateStatus("2026-09-07", hongKongLateNight)).toBe("future");
  });

  test("rejects impossible and malformed dates", () => {
    for (const value of ["2026-02-30", "15/03/2026", "2026-3-7", "", null, undefined, 20260907]) {
      expect(publicDateStatus(value as string | null | undefined), String(value)).toBe("invalid");
    }
    expect(isValidPublicDate("2024-02-29")).toBe(true);
    expect(isValidPublicDate("2025-02-29")).toBe(false);
  });
});

describe("derivedPublicAge", () => {
  test("completed years, including the day before a birthday", () => {
    expect(derivedPublicAge("2020-01-10", hongKongMorning)).toEqual({
      zh: "6 歲",
      en: "6 years old",
    });
    // The birthday itself has not happened yet on 2026-09-07 when born on 2020-09-08.
    expect(derivedPublicAge("2020-09-08", hongKongMorning)).toEqual({
      zh: "5 歲",
      en: "5 years old",
    });
    expect(derivedPublicAge("2020-09-07", hongKongMorning)).toEqual({
      zh: "6 歲",
      en: "6 years old",
    });
  });

  test("completed months while under one year, singular in English", () => {
    expect(derivedPublicAge("2026-06-08", hongKongMorning)).toEqual({
      zh: "2 個月",
      en: "2 months old",
    });
    expect(derivedPublicAge("2026-08-08", hongKongMorning)).toEqual({
      zh: "0 個月",
      en: "0 months old",
    });
    expect(derivedPublicAge("2026-08-07", hongKongMorning)).toEqual({
      zh: "1 個月",
      en: "1 month old",
    });
  });

  test("is null for future or invalid dates", () => {
    expect(derivedPublicAge("2027-01-01", hongKongMorning)).toBeNull();
    expect(derivedPublicAge("2026-02-31", hongKongMorning)).toBeNull();
    expect(derivedPublicAge("", hongKongMorning)).toBeNull();
  });
});

describe("publicAgePresentation", () => {
  test("a recorded birthday wins over the manual columns", () => {
    expect(
      publicAgePresentation({
        birthday: "2020-01-10",
        age: "2 years at intake",
        age_en: "2 years at intake",
        now: hongKongMorning,
      }),
    ).toEqual({ zh: "6 歲", en: "6 years old" });
  });

  test("future birthdays render as unknown instead of a negative age", () => {
    expect(
      publicAgePresentation({ birthday: "2027-01-01", age: "6 歲", now: hongKongMorning }),
    ).toEqual({ zh: "不詳", en: "Unknown" });
  });

  test("without a birthday the manual age is shown, with the English column when recorded", () => {
    expect(
      publicAgePresentation({ birthday: null, age: "約 3 歲", age_en: "about 3 years" }),
    ).toEqual({ zh: "約 3 歲", en: "about 3 years" });
    // No English column: the Chinese age as recorded is the honest fallback.
    expect(publicAgePresentation({ birthday: "", age: "約 3 歲" })).toEqual({
      zh: "約 3 歲",
      en: "約 3 歲",
    });
    expect(publicAgePresentation({})).toEqual({ zh: "不詳", en: "Unknown" });
  });
});
