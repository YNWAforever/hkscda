import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "@/lib/pageHead";

import { PublicPageFrame } from "../../components/site/PublicPageFrame";
import { resilientPublicLoader } from "../../lib/routing/resilientLoader";
import { getAdoptionImpactReport } from "../../lib/adoptions/publicImpact.functions";
import type { AdoptionImpactReport } from "../../lib/adoptions/publicImpact";
import { jsonLdScript, datasetSchema } from "@/lib/schema";

const pageDescription =
  "本頁統計本站領養系統已記錄的成功領養個案，並列出過去 12 個月的宗數；標示「＊」的月份由協會提供。協會自創會以來的領養成效載於年度報告。";
const adoptionImpactSchema = datasetSchema("HKSCDA 領養工作成效", pageDescription);

export const Route = createFileRoute("/report/adoption")({
  loader: resilientPublicLoader(() => getAdoptionImpactReport()),
  errorComponent: AdoptionImpactReportLoadError,
  head: () => ({
    ...pageHead({
      title: "領養工作成效",
      description: pageDescription,
      shareDescription: "本站領養系統已記錄的成功個案總數及過去 12 個月的宗數。",
      path: "/report/adoption",
    }),
    scripts: [jsonLdScript(adoptionImpactSchema)],
  }),
  component: AdoptionImpactReportRoute,
});

function AdoptionImpactReportRoute() {
  const result = Route.useLoaderData();
  if (result.status === "error") return <AdoptionImpactReportLoadError />;
  return <AdoptionImpactReportPage report={result.data} />;
}

function formatAsOf(value: string) {
  return new Intl.DateTimeFormat("zh-HK", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "Asia/Hong_Kong",
  }).format(new Date(value));
}

export function AdoptionImpactReportPage({ report }: { report: AdoptionImpactReport }) {
  return (
    <PublicPageFrame
      eyebrow="透明與問責"
      title="領養工作成效"
      description={pageDescription}
      chapters={[
        {
          eyebrow: "統計口徑",
          title: "怎樣計算一次成功領養",
          description: "統計涵蓋本站領養系統內所有已完成的記錄。每宗個案按核准日期歸入相應月份。",
          bullets: [
            "每份已完成的成功領養記錄計為一宗",
            "每月數字按領養核准日期統計",
            "不公開任何可識別領養者身分的資料",
          ],
        },
        {
          eyebrow: "發佈安排",
          title: "資料截止日期與更新頻率",
          description:
            "每次發佈都會標示資料截止日期與發佈日期，讓讀者知道數字對應的時間範圍；如遇系統故障或未能核實，本頁不會以零值、舊數字或估算數字代替，而會顯示暫時未能載入的訊息。",
        },
      ]}
      cta={{
        eyebrow: "查看其他公開資料",
        title: "年報及審計報告已經公開。",
        description: "如需了解協會的財務與工作紀錄，可先查閱已發佈的年報及審計報告。",
        action: { label: "查看年報及審計", to: "/report/audit" },
      }}
    >
      <section className="section">
        <div className="public-container">
          <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-offset)] p-6 text-center">
            <strong className="block text-4xl font-bold text-[var(--color-primary)]">
              {report.total}
            </strong>
            <span className="mt-2 block text-sm text-[var(--color-text-muted)]">
              本站系統已記錄的成功領養宗數
            </span>
            <a className="text-link mt-3" href="/report/audit">
              查看年報內的歷年領養數字
            </a>
          </div>

          <ul
            className="mt-8 divide-y divide-[var(--color-border)]"
            aria-label="過去12個月領養宗數"
          >
            {report.monthly.map((m) => (
              <li key={m.month} className="flex items-center justify-between py-3">
                <span className="text-[var(--color-text-muted)]">
                  {m.label}
                  {m.source === "manual" ? (
                    <>
                      <sup aria-hidden="true">＊</sup>
                      <span className="sr-only">（協會提供）</span>
                    </>
                  ) : null}
                </span>
                <span className="font-bold text-[var(--color-text)]">{m.count}</span>
              </li>
            ))}
          </ul>

          {report.monthly.some((m) => m.source === "manual") ? (
            <p className="mt-4 text-sm text-[var(--color-text-muted)]">
              ＊ 該月數字由協會提供，並非本站個案系統記錄。
            </p>
          ) : null}
          <p className="mt-2 text-sm text-[var(--color-text-muted)]">
            資料截至 {formatAsOf(report.asOf)}
          </p>
        </div>
      </section>
    </PublicPageFrame>
  );
}

export function AdoptionImpactReportLoadError() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <div
        role="alert"
        className="border border-[var(--color-border)] bg-[var(--color-surface-offset)] p-6"
      >
        <h1 className="text-lg font-bold">暫時未能載入領養成效數據</h1>
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">
          請稍後再試，或電郵至{" "}
          <a className="underline" href="mailto:info@hkscda.com">
            info@hkscda.com
          </a>
          。
        </p>
        <a href="/report/adoption" className="btn-secondary mt-5 min-h-11">
          重新載入 / Retry
        </a>
      </div>
    </main>
  );
}
