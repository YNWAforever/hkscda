import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";

import { canRoleAccessAdminArea } from "../../../lib/admin/access";
import { fetchAdminJson } from "../../../lib/admin/http";
import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import { useAdminPageCopy } from "../adminPageCopy";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy } from "../i18n/copy";
import { LoadFailure } from "../LoadFailure";
import type { AdminNavItemId } from "../adminNav";
import { contentWorkspaceCopy } from "./contentWorkspaceCopy";

type HubItemKey =
  | "content"
  | "adoption"
  | "adoptionGuides"
  | "adoptionImpact"
  | "about"
  | "faq"
  | "knowledge"
  | "governance"
  | "documents"
  | "annualReports"
  | "partnerLogos";

const PAGE_ITEMS: readonly { key: HubItemKey; to: string; governanceOnly?: boolean }[] = [
  { key: "content", to: "/admin/content" },
];

const SITE_ITEMS: readonly { key: HubItemKey; to: string; governanceOnly?: boolean }[] = [
  { key: "adoption", to: "/admin/content/adoption" },
  { key: "adoptionGuides", to: "/admin/content/adoption-guides" },
  { key: "adoptionImpact", to: "/admin/content/adoption-impact" },
  { key: "about", to: "/admin/content/about" },
  { key: "faq", to: "/admin/faq" },
  { key: "knowledge", to: "/admin/content/knowledge" },
  { key: "governance", to: "/admin/governance", governanceOnly: true },
  { key: "partnerLogos", to: "/admin/site/partner-logos" },
];

const LIBRARY_ITEMS: readonly { key: HubItemKey; to: string }[] = [
  { key: "documents", to: "/admin/content/documents" },
  { key: "annualReports", to: "/admin/content/annual-reports" },
];

const HUB_NAV_ITEM_IDS: Partial<Record<HubItemKey, AdminNavItemId>> = {
  content: "content",
  adoption: "adoption-information",
  about: "about-pages",
  faq: "faq",
  knowledge: "knowledge",
  governance: "governance",
  partnerLogos: "partner-logos",
};

function ContentHub({ kind }: { kind: "pages" | "library" | "site" }) {
  const copy = useAdminCopy(contentWorkspaceCopy);
  const { pageCopy } = useAdminPageCopy();
  const { copy: commonCopy } = useAdminLanguage();
  const identity = useQuery(adminIdentityQueryOptions());
  const summaryQuery = useQuery({
    queryKey: ["content-workspace-summary"],
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      const [expired, scheduled, drafts] = await Promise.all([
        fetchAdminJson<{ total: number }>(
          "/api/admin/content-review?kind=content&quality=expired&page=1",
          { signal },
        ),
        fetchAdminJson<{ total: number }>(
          "/api/admin/content-review?kind=content&quality=scheduled&page=1",
          { signal },
        ),
        fetchAdminJson<{ total: number }>("/api/admin/content?status=draft&page=1&pageSize=1", {
          signal,
        }),
      ]);
      return { expired: expired.total, scheduled: scheduled.total, drafts: drafts.total };
    },
  });
  const canGovernance = identity.data
    ? canRoleAccessAdminArea(identity.data.admin.role, "governanceManagement")
    : false;
  const items =
    kind === "pages"
      ? PAGE_ITEMS.filter((item) => !item.governanceOnly || canGovernance)
      : kind === "site"
        ? SITE_ITEMS.filter((item) => !item.governanceOnly || canGovernance)
        : LIBRARY_ITEMS;
  const title =
    kind === "pages"
      ? copy.hub.pagesTitle
      : kind === "site"
        ? copy.hub.siteTitle
        : copy.hub.libraryTitle;
  const intro =
    kind === "pages"
      ? copy.hub.pagesIntro
      : kind === "site"
        ? copy.hub.siteIntro
        : copy.hub.libraryIntro;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 p-4 sm:space-y-5 sm:p-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--color-panel)]">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--color-text-muted)]">{intro}</p>
      </div>
      <section aria-labelledby="content-review-summary" className="space-y-2">
        <h2
          id="content-review-summary"
          className="text-base font-semibold text-[var(--color-panel)]"
        >
          {copy.reviewSummary.heading}
        </h2>
        {summaryQuery.isLoading ? (
          <p role="status" className="text-sm text-[var(--color-text-muted)]">
            {pageCopy.common.loading}
          </p>
        ) : summaryQuery.error ? (
          <LoadFailure
            error={summaryQuery.error}
            onRetry={() => void summaryQuery.refetch()}
            retrying={summaryQuery.isFetching}
          />
        ) : summaryQuery.data ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <Link
              to="/admin/content"
              search={{ quality: "expired", backlog: "content" }}
              className="flex min-h-24 flex-col justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 hover:border-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            >
              <span className="text-sm font-medium text-[var(--color-text-muted)]">
                {copy.reviewSummary.expired}
              </span>
              <span className="text-2xl font-bold tabular-nums text-[var(--color-panel)]">
                {summaryQuery.data.expired}
              </span>
              <span className="text-sm font-semibold text-[var(--color-primary)]">
                {copy.reviewSummary.reviewOldest}
              </span>
            </Link>
            <Link
              to="/admin/content"
              search={{ quality: "scheduled", backlog: "content" }}
              className="flex min-h-24 flex-col justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 hover:border-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            >
              <span className="text-sm font-medium text-[var(--color-text-muted)]">
                {copy.reviewSummary.scheduled}
              </span>
              <span className="text-2xl font-bold tabular-nums text-[var(--color-panel)]">
                {summaryQuery.data.scheduled}
              </span>
              <span className="text-sm font-semibold text-[var(--color-primary)]">
                {copy.reviewSummary.open}
              </span>
            </Link>
            <Link
              to="/admin/content"
              search={{ status: "draft" }}
              className="flex min-h-24 flex-col justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 hover:border-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            >
              <span className="text-sm font-medium text-[var(--color-text-muted)]">
                {copy.reviewSummary.drafts}
              </span>
              <span className="text-2xl font-bold tabular-nums text-[var(--color-panel)]">
                {summaryQuery.data.drafts}
              </span>
              <span className="text-sm font-semibold text-[var(--color-primary)]">
                {copy.reviewSummary.open}
              </span>
            </Link>
          </div>
        ) : null}
      </section>
      <div className="grid gap-3 md:grid-cols-2">
        {items.map((item) => {
          const text = copy.hub.items[item.key];
          const navItemId = HUB_NAV_ITEM_IDS[item.key];
          const label = navItemId ? commonCopy.navItems[navItemId] : text.label;
          return (
            <Link
              key={item.key}
              to={item.to}
              className="group flex min-h-28 flex-col justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 transition-colors hover:border-[var(--color-primary)] hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            >
              <div>
                <h2 className="text-base font-semibold text-[var(--color-panel)]">{label}</h2>
                <p className="mt-1 text-sm text-[var(--color-text-muted)]">{text.description}</p>
              </div>
              <span className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--color-primary)]">
                {copy.hub.open}
                <ArrowRight className="h-4 w-4" aria-hidden />
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export function ContentPagesHub() {
  return <ContentHub kind="pages" />;
}

export function ContentLibraryHub() {
  return <ContentHub kind="library" />;
}

export function ContentSiteHub() {
  return <ContentHub kind="site" />;
}
