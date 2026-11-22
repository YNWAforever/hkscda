import { createFileRoute, Link } from "@tanstack/react-router";
import { pageHead } from "@/lib/pageHead";
import { ExternalLink, FileText } from "lucide-react";
import { PublicPageFrame } from "@/components/site/PublicPageFrame";
import { brand } from "@/lib/brand/brand";
import { loadPublishedAnnualReports } from "@/lib/documents/public.server";
import { asContextFreeRouteLoader } from "@/lib/documents/routeLoaders.server";
import { resilientPublicLoader } from "@/lib/routing/resilientLoader";
import type { AnnualReport } from "@/lib/documents/types";
import { annualReportErratum, hasAnnualReportErratum } from "@/lib/documents/annualReportErratum";
import { legacyAuditArchiveUrl, legacyAuditReports } from "@/lib/documents/legacyAuditReports";
import { jsonLdScript, datasetSchema } from "@/lib/schema";

const pageTitle = "年報及審計報告 Annual and Audit Reports";
const pageDescription = "查閱協會年度工作回顧及過往核數報告。";
const annualReportSchema = datasetSchema("HKSCDA 年度報告", pageDescription);

export const Route = createFileRoute("/report/audit")({
  loader: resilientPublicLoader(asContextFreeRouteLoader(loadPublishedAnnualReports)),
  errorComponent: AnnualReportLoadError,
  head: () => ({
    ...pageHead({ title: pageTitle, description: pageDescription, path: "/report/audit" }),
    scripts: [jsonLdScript(annualReportSchema)],
  }),
  component: AnnualReportRoute,
});

function AnnualReportRoute() {
  const result = Route.useLoaderData();
  if (result.status === "error") return <AnnualReportLoadError />;
  return <AnnualReportPage reports={result.data} />;
}

export function AnnualReportPage({
  reports,
  loadFailed = false,
}: {
  reports: AnnualReport[];
  loadFailed?: boolean;
}) {
  const availableReports = reports.filter((report) => report.document.fileUrl !== null);

  return (
    <PublicPageFrame eyebrow="透明與問責" title={pageTitle} description={pageDescription}>
      <section className="section">
        <div className="public-container space-y-8">
          <nav className="text-sm text-[var(--color-text-muted)]" aria-label="麵包屑導航">
            <Link
              to="/"
              className="inline-flex min-h-11 items-center transition-colors hover:text-[var(--color-primary)]"
            >
              主頁
            </Link>
            <span className="mx-2">/</span>
            <span className="text-[var(--color-text)]">年報及審計報告</span>
          </nav>

          <section aria-labelledby="annual-reports-title">
            <h2 id="annual-reports-title" className="mb-4 font-display text-2xl font-bold">
              年度報告 <span lang="en">Annual Reports</span>
            </h2>
            {availableReports.length > 0 ? (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                {availableReports.map((report) => (
                  <article
                    key={report.id}
                    className="flex min-h-64 flex-col border border-[var(--color-border)] bg-[var(--color-surface)] p-6"
                  >
                    <FileText
                      className="h-9 w-9 text-[var(--color-primary)]"
                      strokeWidth={1.7}
                      aria-hidden="true"
                    />
                    <p className="mt-6 text-xs font-bold uppercase text-[var(--color-text-muted)]">
                      {formatReportYearLabel(report.yearLabel)}
                    </p>
                    <h3 className="mt-2 text-lg font-bold leading-snug text-[var(--color-text)]">
                      {report.title}
                    </h3>
                    <p className="mt-3 text-sm text-[var(--color-text-muted)]">
                      PDF · {formatFileSize(report.document.byteSize)}
                    </p>
                    {hasAnnualReportErratum(report.document) ? <AnnualReportErratum /> : null}
                    <a
                      aria-label={`查看 ${report.title}（在新分頁開啟） / View report in a new tab`}
                      aria-describedby={
                        hasAnnualReportErratum(report.document)
                          ? "annual-report-erratum"
                          : undefined
                      }
                      href={report.document.fileUrl!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-primary mt-auto min-h-11 w-full"
                    >
                      查看報告 / View Report
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    </a>
                  </article>
                ))}
              </div>
            ) : (
              <div
                role={loadFailed ? "alert" : undefined}
                className="border border-[var(--color-border)] bg-[var(--color-surface-offset)] p-6"
              >
                <h3 className="text-lg font-bold">
                  {loadFailed ? "暫時未能載入年度報告" : "年度報告暫時未能提供"}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--color-text-muted)]">
                  如需查詢，請電郵至{" "}
                  <a
                    className="font-medium text-[var(--color-primary)] underline"
                    href={`mailto:${brand.org.email}`}
                  >
                    {brand.org.email}
                  </a>
                  。
                </p>
                {loadFailed ? (
                  <a href="/report/audit" className="btn-secondary mt-5 min-h-11">
                    重新載入 / Retry
                  </a>
                ) : null}
              </div>
            )}
          </section>

          <section
            aria-labelledby="audit-reports-title"
            className="border-t border-[var(--color-border)] pt-8"
          >
            <h2 id="audit-reports-title" className="font-display text-2xl font-bold">
              核數報告 <span lang="en">Auditor’s Reports</span>
            </h2>
            <ul className="mt-4 divide-y divide-[var(--color-border)]">
              {legacyAuditReports.map(({ year, href }) => (
                <li key={year}>
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${year} 年核數報告（PDF，在新分頁開啟） / ${year} Auditor’s Report (PDF, opens in a new tab)`}
                    className="text-link flex min-h-11 flex-wrap items-center gap-2 py-3"
                  >
                    {year} 年核數報告 <span lang="en">/ {year} Auditor’s Report (PDF)</span>
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
            <a
              href={legacyAuditArchiveUrl}
              className="text-link mt-3 inline-flex min-h-11 items-center"
            >
              查看協會原有核數報告庫
            </a>
          </section>
        </div>
      </section>
    </PublicPageFrame>
  );
}

export function AnnualReportLoadError() {
  return <AnnualReportPage reports={[]} loadFailed />;
}

function AnnualReportErratum() {
  return (
    <aside className="my-4 border-l-4 border-[var(--color-primary)] bg-[var(--color-surface-offset)] p-4 text-sm leading-relaxed">
      <h4 id="annual-report-erratum" className="font-bold">
        2025–26 年報勘誤 <span lang="en">/ 2025–26 Annual Report erratum</span>
      </h4>
      <p className="mt-2">
        PDF 第 3 及第 4 頁的英文統計截止年份誤列為 2025 年。協會自 2007 年成立至 2026 年 3 月 31
        日，累計為 7,072 隻動物安排領養，包括 5,192 隻貓及 1,880 隻狗。
      </p>
      <p className="mt-2" lang="en">
        The English text on PDF pages 3 and 4 gives the cutoff year as 2025. The cumulative adoption
        total from the Association’s founding in 2007 through 31 March 2026 was 7,072 animals,
        including 5,192 cats and 1,880 dogs.
      </p>
      <a
        href={annualReportErratum.sourcePath}
        className="text-link mt-2 flex min-h-11 flex-wrap items-center gap-1"
      >
        年報摘要 <span lang="en">/ Report summary</span>
      </a>
      <a
        href={annualReportErratum.downloadPath}
        download
        className="text-link inline-flex min-h-11 flex-wrap items-center gap-1"
      >
        下載勘誤 <span lang="en">/ Download erratum (PDF)</span>
      </a>
    </aside>
  );
}

function formatReportYearLabel(yearLabel: string) {
  const match = /^(\d{4})[-/](\d{2}|\d{4})$/.exec(yearLabel.trim());
  if (!match) return yearLabel;

  const [, startYear, endYear] = match;
  const shortEndYear = endYear.length === 4 ? endYear.slice(2) : endYear;
  return `${startYear}–${shortEndYear}`;
}

function formatFileSize(byteSize: number) {
  if (byteSize < 1024 * 1024) {
    return `${Math.max(1, Math.round(byteSize / 1024))} KB`;
  }
  return `${(byteSize / (1024 * 1024)).toFixed(1)} MB`;
}
