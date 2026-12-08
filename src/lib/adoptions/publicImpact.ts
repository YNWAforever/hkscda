export type SpeciesTotals = { cat: number; dog: number };

export type TrailingMonth = {
  month: string; // "YYYY-MM"
  start: string; // "YYYY-MM-DD", inclusive
  end: string; // "YYYY-MM-DD", exclusive
  label: string; // zh-HK, e.g. "2026年8月"
};

export type AdoptionImpactMonthSource = "system" | "manual";

export type AdoptionImpactReport = {
  total: number;
  monthly: Array<{
    month: string;
    label: string;
    count: number;
    source: AdoptionImpactMonthSource;
  }>;
  asOf: string; // ISO
};

const HONG_KONG_UTC_OFFSET_MS = 8 * 60 * 60 * 1000;

export function trailingMonths(now: Date, count = 12): TrailingMonth[] {
  // The window ends at the current Hong Kong month (UTC+8, no daylight saving). Reading the
  // UTC month dropped the new month for the first eight hours of each 1st, in Hong Kong time.
  const hongKongNow = new Date(now.getTime() + HONG_KONG_UTC_OFFSET_MS);
  const nowYear = hongKongNow.getUTCFullYear();
  const nowMonth = hongKongNow.getUTCMonth();
  const months: TrailingMonth[] = [];

  for (let i = count - 1; i >= 0; i--) {
    const start = new Date(Date.UTC(nowYear, nowMonth - i, 1));
    const end = new Date(Date.UTC(nowYear, nowMonth - i + 1, 1));
    const month = `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, "0")}`;
    const label = new Intl.DateTimeFormat("zh-HK", {
      year: "numeric",
      month: "long",
      timeZone: "Asia/Hong_Kong",
    }).format(start);

    months.push({
      month,
      start: start.toISOString().slice(0, 10),
      end: end.toISOString().slice(0, 10),
      label,
    });
  }

  return months;
}

export function buildAdoptionImpactReport(input: {
  total: number;
  monthlyCounts: Record<string, number>;
  /** Association-provided figures, keyed `YYYY-MM`; they replace that month's system count. */
  manualCounts?: Record<string, number>;
  now: Date;
}): AdoptionImpactReport {
  const months = trailingMonths(input.now);
  const manual = input.manualCounts ?? {};
  return {
    total: input.total,
    monthly: months.map((m) => {
      const hasManual = Object.prototype.hasOwnProperty.call(manual, m.month);
      return {
        month: m.month,
        label: m.label,
        count: hasManual ? manual[m.month] : (input.monthlyCounts[m.month] ?? 0),
        source: hasManual ? "manual" : "system",
      };
    }),
    asOf: input.now.toISOString(),
  };
}
