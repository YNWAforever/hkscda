import { expect, mock, test } from "bun:test";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import type { AnnualReport } from "@/lib/documents/types";
import { annualReportErratum } from "@/lib/documents/annualReportErratum";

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

const report2526: AnnualReport = {
  id: "11111111-1111-4111-8111-111111111111",
  title: "2025-2026 Annual Report",
  yearLabel: "2025-26",
  document: {
    id: "22222222-2222-4222-8222-222222222222",
    kind: "annual_report",
    title: "2025-2026 Annual Report",
    language: "bilingual",
    bucketName: "site-documents",
    objectPath: "annual-reports/2025-26.pdf",
    fileUrl: "https://documents.example/2025-26.pdf",
    mimeType: "application/pdf",
    byteSize: 29_400_000,
    checksumSha256: null,
    isPublished: true,
    sortOrder: 0,
    createdAt: "2026-07-18T00:00:00.000Z",
    updatedAt: "2026-07-18T00:00:00.000Z",
  },
  isPublished: true,
  sortOrder: 0,
  createdAt: "2026-07-18T00:00:00.000Z",
  updatedAt: "2026-07-18T00:00:00.000Z",
};

const report2425: AnnualReport = {
  ...report2526,
  id: "33333333-3333-4333-8333-333333333333",
  title: "2024-2025 Year-End Review Winter Edition",
  yearLabel: "2024-25",
  document: {
    ...report2526.document,
    id: "44444444-4444-4444-8444-444444444444",
    title: "2024-2025 Year-End Review Winter Edition",
    objectPath: "annual-reports/2024-25.pdf",
    fileUrl: "https://documents.example/2024-25.pdf",
    byteSize: 8_500_000,
  },
};

test("renders annual reports and removes all sensitive audit summaries", async () => {
  const { AnnualReportPage } = await import("./audit");
  const html = renderToString(
    <AnnualReportPage
      reports={[
        report2526,
        report2425,
        {
          ...report2425,
          id: "55555555-5555-4555-8555-555555555555",
          title: "Unavailable report",
          document: { ...report2425.document, fileUrl: null },
        },
      ]}
    />,
  );

  expect(html).toContain("年報及審計報告 Annual and Audit Reports");
  expect(html).toContain("年度報告");
  expect(html).not.toContain("Auditor’s Reports");
  expect(html).not.toContain("核數報告");
  expect(html).not.toContain("audit_reports/HKSCDA_Audit_Report");
  expect(html).toContain("2025-2026 Annual Report");
  expect(html).toContain("2024-2025 Year-End Review Winter Edition");
  expect(html).not.toContain("Unavailable report");
  expect(html).not.toContain("總收入");
  expect(html).not.toContain("總支出");
  expect(html).not.toContain("盈餘");
  expect(html).toContain(">2025–26<");
  expect(html).toContain(">2024–25<");
  expect(html.match(/查看報告 \/ View Report/g)).toHaveLength(2);
  expect(html).toContain(
    'aria-label="查看 2025-2026 Annual Report（在新分頁開啟） / View report in a new tab"',
  );
  expect(html.match(/target="_blank"/g)).toHaveLength(2);
  expect(html.match(/rel="noopener noreferrer"/g)).toHaveLength(2);
});

test("the load error offers a retry without any legacy auditor report links", async () => {
  const { AnnualReportLoadError } = await import("./audit");
  const html = renderToString(<AnnualReportLoadError />);
  expect(html).toContain('role="alert"');
  expect(html).toContain("暫時未能載入年度報告");
  expect(html).toContain('href="/report/audit"');
  expect(html).not.toContain("audit_reports/HKSCDA_Audit_Report");
  expect(html).not.toContain("核數報告");
  expect(html).not.toContain("查看協會原有核數報告庫");
});

test("keeps the report and erratum links without displaying the erratum wording", async () => {
  const { AnnualReportPage } = await import("./audit");
  const original = {
    ...report2526,
    document: {
      ...report2526.document,
      id: annualReportErratum.assetId,
      checksumSha256: annualReportErratum.checksumSha256,
      fileUrl: `/api/documents/${annualReportErratum.assetId}`,
    },
  };
  const html = renderToString(<AnnualReportPage reports={[original, report2425]} />);
  expect(html).not.toContain("2025–26 年報勘誤");
  expect(html).not.toContain("2025–26 Annual Report erratum");
  expect(html).not.toContain("英文統計截止年份誤列");
  expect(html).not.toContain("The English text on PDF pages 3 and 4");
  expect(html).toContain(`href="${annualReportErratum.sourcePath}"`);
  expect(html).toContain(`href="${annualReportErratum.downloadPath}" download`);
  expect(html.indexOf(annualReportErratum.downloadPath)).toBeLessThan(
    html.indexOf(`/api/documents/${annualReportErratum.assetId}`),
  );
  expect(html).not.toContain('aria-describedby="annual-report-erratum"');
  for (const change of [
    { id: report2526.document.id },
    { checksumSha256: "a".repeat(64) },
    { checksumSha256: null },
    { objectPath: "annual-reports/reissued.pdf" },
    { fileUrl: null },
  ]) {
    const replacement = { ...original, document: { ...original.document, ...change } };
    expect(renderToString(<AnnualReportPage reports={[replacement]} />)).not.toContain(
      annualReportErratum.downloadPath,
    );
  }
});

test("the route head carries the JSON-LD data block for nonce-stamped rendering", async () => {
  const { Route } = await import("./audit");
  const head = (
    Route as unknown as { head: () => { scripts?: Array<{ type: string; children: string }> } }
  ).head();
  expect(head.scripts).toHaveLength(1);
  expect(head.scripts?.[0]?.type).toBe("application/ld+json");
  expect(JSON.parse(head.scripts?.[0]?.children ?? "{}")["@type"]).toBe("Dataset");
});
