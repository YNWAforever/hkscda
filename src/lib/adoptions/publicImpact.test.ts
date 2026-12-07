import { describe, expect, test } from "bun:test";
import { buildAdoptionImpactReport, trailingMonths } from "./publicImpact";

describe("trailingMonths", () => {
  test("returns 12 months ending at the given date, oldest first", () => {
    const months = trailingMonths(new Date("2026-08-15T00:00:00.000Z"));

    expect(months).toHaveLength(12);
    expect(months[0].month).toBe("2025-09");
    expect(months[11].month).toBe("2026-08");
    expect(months[11].start).toBe("2026-08-01");
    expect(months[11].end).toBe("2026-09-01");
    expect(months[11].label).toBe("2026年8月");
  });

  test("handles a January now correctly across the year boundary", () => {
    const months = trailingMonths(new Date("2026-01-10T00:00:00.000Z"));

    expect(months[0].month).toBe("2025-02");
    expect(months[11].month).toBe("2026-01");
  });

  test("ends at the Hong Kong month in the first hours of the 1st (UTC still the month before)", () => {
    // 2026-12-01 03:00 in Hong Kong.
    const months = trailingMonths(new Date("2026-11-30T19:00:00.000Z"));

    expect(months[11].month).toBe("2026-12");
    expect(months[11].start).toBe("2026-12-01");
    expect(months[11].end).toBe("2027-01-01");
    expect(months[11].label).toBe("2026年12月");
  });
});

describe("buildAdoptionImpactReport", () => {
  test("uses an association figure for that month and marks its source", () => {
    const report = buildAdoptionImpactReport({
      total: 342,
      monthlyCounts: { "2026-08": 5, "2026-06": 2 },
      manualCounts: { "2026-08": 12, "2026-07": 0 },
      now: new Date("2026-08-15T00:00:00.000Z"),
    });

    expect(report.total).toBe(342);
    expect(report.monthly.find((m) => m.month === "2026-08")).toEqual({
      month: "2026-08",
      label: "2026年8月",
      count: 12,
      source: "manual",
    });
    // A real zero supplied by the association is still a manual month, not a fallback.
    expect(report.monthly.find((m) => m.month === "2026-07")).toMatchObject({
      count: 0,
      source: "manual",
    });
    expect(report.monthly.find((m) => m.month === "2026-06")).toMatchObject({
      count: 2,
      source: "system",
    });
  });

  test("zero-fills months with no adoptions and keeps the lifetime total separate", () => {
    const report = buildAdoptionImpactReport({
      total: 342,
      monthlyCounts: { "2026-08": 5, "2026-06": 2 },
      now: new Date("2026-08-15T00:00:00.000Z"),
    });

    expect(report.total).toBe(342);
    expect(report.monthly).toHaveLength(12);
    expect(report.monthly.find((m) => m.month === "2026-08")?.count).toBe(5);
    expect(report.monthly.find((m) => m.month === "2026-07")?.count).toBe(0);
    expect(report.asOf).toBe("2026-08-15T00:00:00.000Z");
  });
});
