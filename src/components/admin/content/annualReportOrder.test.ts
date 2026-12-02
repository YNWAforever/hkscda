import { describe, expect, test } from "bun:test";

import {
  annualReportOrderBlurred,
  annualReportOrderEdited,
  annualReportOrderFailed,
  annualReportOrderMessage,
  annualReportOrderSucceeded,
  annualReportOrderValue,
  EMPTY_ANNUAL_REPORT_ORDER_STATE,
  parseAnnualReportOrder,
} from "./annualReportOrder";

describe("annual report sort field state", () => {
  test("an untouched or unchanged field is never sent", () => {
    expect(annualReportOrderBlurred(EMPTY_ANNUAL_REPORT_ORDER_STATE, "report-1", 3)).toEqual({
      state: EMPTY_ANNUAL_REPORT_ORDER_STATE,
      commit: null,
    });

    const edited = annualReportOrderEdited(EMPTY_ANNUAL_REPORT_ORDER_STATE, "report-1", "3");
    expect(annualReportOrderBlurred(edited, "report-1", 3)).toEqual({
      state: EMPTY_ANNUAL_REPORT_ORDER_STATE,
      commit: null,
    });
  });

  test("a negative, decimal or blank entry is refused and the stored value returns", () => {
    for (const raw of ["-1", "1.5", "", "   ", "abc", "1e3"]) {
      const result = annualReportOrderBlurred(
        annualReportOrderEdited(EMPTY_ANNUAL_REPORT_ORDER_STATE, "report-1", raw),
        "report-1",
        3,
      );
      expect(result.commit, raw).toBeNull();
      expect(annualReportOrderValue(result.state, "report-1", 3), raw).toBe("3");
      expect(annualReportOrderMessage(result.state, "report-1"), raw).toBe("invalid");
    }
  });

  test("a valid new order is sent once and shown while it saves", () => {
    const result = annualReportOrderBlurred(
      annualReportOrderEdited(EMPTY_ANNUAL_REPORT_ORDER_STATE, "report-1", " 7 "),
      "report-1",
      3,
    );

    expect(result.commit).toBe(7);
    expect(annualReportOrderValue(result.state, "report-1", 3)).toBe("7");
    expect(annualReportOrderMessage(result.state, "report-1")).toBeNull();
  });

  test("a successful save drops the draft, so a refreshed saved order is what the row shows", () => {
    const committed = annualReportOrderBlurred(
      annualReportOrderEdited(EMPTY_ANNUAL_REPORT_ORDER_STATE, "report-1", "7"),
      "report-1",
      3,
    ).state;
    const saved = annualReportOrderSucceeded(committed, "report-1", 7);

    expect(saved.drafts["report-1"]).toBeUndefined();
    expect(annualReportOrderValue(saved, "report-1", 7)).toBe("7");
    // Another admin (or a later refetch) sets 9: no stale draft hides it.
    expect(annualReportOrderValue(saved, "report-1", 9)).toBe("9");
    expect(annualReportOrderMessage(saved, "report-1")).toBeNull();
  });

  test("a failed save keeps only a message over the authoritative stored order", () => {
    const committed = annualReportOrderBlurred(
      annualReportOrderEdited(EMPTY_ANNUAL_REPORT_ORDER_STATE, "report-1", "7"),
      "report-1",
      3,
    ).state;
    const failed = annualReportOrderFailed(committed, "report-1", 7);

    expect(failed.drafts["report-1"]).toBeUndefined();
    expect(annualReportOrderMessage(failed, "report-1")).toBe("failed");
    expect(annualReportOrderValue(failed, "report-1", 3)).toBe("3");
    // The stored value is read from the row, so a refreshed saved order still appears.
    expect(annualReportOrderValue(failed, "report-1", 5)).toBe("5");
  });

  test("a late reply for an older value cannot wipe a more recent edit", () => {
    const newerEdit = annualReportOrderEdited(EMPTY_ANNUAL_REPORT_ORDER_STATE, "report-1", "9");

    expect(annualReportOrderSucceeded(newerEdit, "report-1", 7)).toEqual(newerEdit);
    expect(annualReportOrderFailed(newerEdit, "report-1", 7)).toEqual(newerEdit);
    expect(
      annualReportOrderValue(annualReportOrderFailed(newerEdit, "report-1", 7), "report-1", 3),
    ).toBe("9");
  });

  test("typing clears an earlier warning", () => {
    const failed = annualReportOrderFailed(
      annualReportOrderEdited(EMPTY_ANNUAL_REPORT_ORDER_STATE, "report-1", "7"),
      "report-1",
      7,
    );
    const edited = annualReportOrderEdited(failed, "report-1", "4");

    expect(annualReportOrderMessage(edited, "report-1")).toBeNull();
    expect(annualReportOrderValue(edited, "report-1", 3)).toBe("4");
  });

  test("parses only non-negative integers", () => {
    expect(parseAnnualReportOrder("0")).toBe(0);
    expect(parseAnnualReportOrder("007")).toBe(7);
    expect(parseAnnualReportOrder(" 12 ")).toBe(12);

    for (const raw of ["", "-1", "1.5", "abc", "1e3", "9007199254740993"]) {
      expect(parseAnnualReportOrder(raw), raw).toBeNull();
    }
  });
});
