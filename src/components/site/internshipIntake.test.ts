import { describe, expect, test } from "bun:test";

import { internshipIntakeWindow, parseInternshipIntake } from "./internshipIntake";

const valid = {
  version: "3",
  settings: {
    enabled: true,
    name: "獸醫學生實習申請",
    shelters: ["cat", "dog"],
    opens_at: null,
    closes_at: "2026-12-31T00:00:00Z",
    instructions: "請上載學生證明。",
  },
};

describe("internship intake parsing", () => {
  test("accepts the published intake", () => {
    expect(parseInternshipIntake(valid)).toEqual(valid);
  });

  test("rejects an error body, an empty result and a missing shelter list", () => {
    // Each of these used to reach `intake.settings.shelters.map` and throw.
    expect(parseInternshipIntake({ error: "未能處理，請重新整理後再試" })).toBeNull();
    expect(parseInternshipIntake([])).toBeNull();
    expect(parseInternshipIntake(null)).toBeNull();
    expect(
      parseInternshipIntake({ ...valid, settings: { ...valid.settings, shelters: undefined } }),
    ).toBeNull();
  });

  test("rejects dates without a time zone and inconsistent application windows", () => {
    const settings = { ...valid.settings, opens_at: "2026-12-01T08:00:00+08:00" };
    expect(parseInternshipIntake({ ...valid, settings })).not.toBeNull();
    expect(
      parseInternshipIntake({
        ...valid,
        settings: { ...settings, opens_at: "2026-12-01T08:00:00" },
      }),
    ).toBeNull();
    expect(
      parseInternshipIntake({ ...valid, settings: { ...settings, closes_at: settings.opens_at } }),
    ).toBeNull();
    expect(parseInternshipIntake({ ...valid, settings: { ...settings, shelters: [] } })).toBeNull();
  });

  test("fills optional fields it cannot read with safe defaults", () => {
    const parsed = parseInternshipIntake({
      version: "1",
      settings: { enabled: false, name: "實習", shelters: [] },
    });
    expect(parsed?.settings.instructions).toBe("");
    expect(parsed?.settings.closes_at).toBeNull();
  });
});

describe("published intake window", () => {
  const settings = { ...valid.settings, opens_at: "2026-12-01T08:00:00+08:00" };
  const opens = Date.parse(settings.opens_at);
  const closes = Date.parse(settings.closes_at);

  test("disabled intake stays closed even when the schedule has a future opening", () => {
    expect(internshipIntakeWindow({ ...settings, enabled: false }, opens - 1).status).toBe(
      "closed",
    );
  });

  test("opening is inclusive and closing is exclusive", () => {
    expect(internshipIntakeWindow(settings, opens - 1)).toMatchObject({
      status: "scheduled",
      nextChange: opens,
    });
    expect(internshipIntakeWindow(settings, opens)).toEqual({ status: "open", nextChange: closes });
    expect(internshipIntakeWindow(settings, closes - 1).status).toBe("open");
    expect(internshipIntakeWindow(settings, closes).status).toBe("closed");
  });
});
