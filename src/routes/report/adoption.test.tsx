import { expect, mock, test } from "bun:test";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";

import type { AdoptionImpactReport } from "@/lib/adoptions/publicImpact";

const realReactRouter = await import("@tanstack/react-router");

mock.module("@tanstack/react-router", () => ({
  ...realReactRouter,
  createFileRoute: () => (options: unknown) => options,
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

const report: AdoptionImpactReport = {
  total: 342,
  monthly: [
    { month: "2025-09", label: "2025年9月", count: 8, source: "system" },
    { month: "2025-10", label: "2025年10月", count: 5, source: "system" },
    { month: "2025-11", label: "2025年11月", count: 6, source: "system" },
    { month: "2025-12", label: "2025年12月", count: 4, source: "system" },
    { month: "2026-01", label: "2026年1月", count: 3, source: "system" },
    { month: "2026-02", label: "2026年2月", count: 7, source: "system" },
    { month: "2026-03", label: "2026年3月", count: 9, source: "system" },
    { month: "2026-04", label: "2026年4月", count: 6, source: "system" },
    { month: "2026-05", label: "2026年5月", count: 5, source: "system" },
    { month: "2026-06", label: "2026年6月", count: 4, source: "system" },
    { month: "2026-07", label: "2026年7月", count: 6, source: "system" },
    { month: "2026-08", label: "2026年8月", count: 5, source: "system" },
  ],
  asOf: "2026-08-15T00:00:00.000Z",
};

test("renders the lifetime total and all 12 months", async () => {
  const { AdoptionImpactReportPage } = await import("./adoption");
  const html = renderToString(<AdoptionImpactReportPage report={report} />);

  expect(html).toContain("342");
  expect(html).toContain("本站系統已記錄的成功領養宗數");
  expect(html.replace(/<[^>]+>/g, "")).toContain("協會自創會以來的領養成效載於年度報告");
  expect(html).toContain('href="/report/audit"');
  expect(html).toContain("2025年9月");
  expect(html).toContain("2026年8月");
  expect(html).not.toContain("暫未發佈");
  expect(html.match(/<h1/g) ?? []).toHaveLength(1);
});

test("marks an association-provided month and explains the asterisk", async () => {
  const { AdoptionImpactReportPage } = await import("./adoption");
  const manualReport: AdoptionImpactReport = {
    ...report,
    monthly: report.monthly.map((month) =>
      month.month === "2026-08" ? { ...month, count: 12, source: "manual" } : month,
    ),
  };
  const html = renderToString(<AdoptionImpactReportPage report={manualReport} />);

  expect(html).toContain("2026年8月");
  expect(html).toContain("＊");
  expect(html).toContain("該月數字由協會提供");
  expect(html).toContain("342");
  expect(html).toContain(">12<");
});

test("renders a real verified zero without suppressing it", async () => {
  const { AdoptionImpactReportPage } = await import("./adoption");
  const zeroReport: AdoptionImpactReport = { ...report, total: 0 };
  const html = renderToString(<AdoptionImpactReportPage report={zeroReport} />);

  expect(html).toContain(">0<");
});

test("shows a distinct temporarily-unavailable state on load failure", async () => {
  const { AdoptionImpactReportLoadError } = await import("./adoption");
  const html = renderToString(<AdoptionImpactReportLoadError />);

  expect(html).toContain("暫時未能載入");
  expect(html).not.toContain("暫未發佈");
  expect(html).toContain('role="alert"');
});

test("the adoption report route head carries the JSON-LD data block", async () => {
  const { Route } = await import("./adoption");
  const head = (
    Route as unknown as { head: () => { scripts?: Array<{ type: string; children: string }> } }
  ).head();
  expect(head.scripts).toHaveLength(1);
  expect(head.scripts?.[0]?.type).toBe("application/ld+json");
  expect(JSON.parse(head.scripts?.[0]?.children ?? "{}")["@type"]).toBe("Dataset");
});
