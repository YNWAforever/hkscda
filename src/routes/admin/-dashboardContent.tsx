import { lazyRouteComponent, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, useEffect, useState } from "react";
import {
  animalEditorSearch,
  animalListDefaults,
  parseAdminListSearch,
  rememberAnimalTab,
  type AdminListSearch,
  type AnimalTabMemory,
  type AnimalListState,
} from "../../lib/animals/adminListState";

import { AnimalsTable } from "../../components/admin/AnimalsTable";
import { MediaRepairQueue } from "../../components/admin/MediaRepairQueue";
import { MediaRepairFocus } from "../../components/admin/animals/MediaRepairFocus";
import { operationsCopy } from "../../components/admin/operations/copy";
import { AnimalPhotoFramingPanel } from "../../components/admin/AnimalPhotoFramingPanel";
import { PhotoBacklog } from "../../components/admin/animals/PhotoBacklog";
import { fetchAdminJson } from "../../lib/admin/http";
import { AdminHttpError } from "../../lib/admin/session";
import { SavedFilterControls } from "../../components/admin/SavedFilterControls";
import type { Animal } from "../../types/animal";
import { useAdminLanguage } from "../../components/admin/adminI18n";
import { useAdminCopy } from "../../components/admin/i18n/copy";
import { canRoleAccessAdminArea } from "../../lib/admin/access";
import { adminIdentityQueryOptions } from "../../lib/admin/identity";
import { dashboardCopy } from "./-dashboardCopy";

import { PaymentsPanel } from "./-paymentsPanel";

const PledgeReviewLane = lazyRouteComponent(
  () => import("../../components/admin/sponsorship/PledgeReviewLane"),
  "PledgeReviewLane",
);

/**
 * The dashboard's content, kept out of the route file: an extra export from a route file is
 * not code-split, so it (and the tables it renders) stayed in the entry bundle.
 */

/** The sections the dashboard route accepts in its search string. */
type DashboardSection = AdminListSearch["section"];

export function AdminDashboardContent({
  section,
  search,
  onSearchChange,
}: {
  section: DashboardSection;
  search: AdminListSearch;
  onSearchChange: (search: AdminListSearch) => void;
}) {
  const queryClient = useQueryClient();
  const { copy } = useAdminLanguage();
  const page = useAdminCopy(dashboardCopy);
  const dashboard = useAdminCopy(operationsCopy).shortcuts;
  const [tabMemory, setTabMemory] = useState<AnimalTabMemory>({});
  const animalSection =
    section === "cat" || section === "dog" || section === "sponsor" ? section : null;
  const isAnimalSection = animalSection !== null;
  const editorSearch = animalEditorSearch(search);
  useEffect(() => {
    if (section === "cat" || section === "dog" || section === "sponsor") {
      setTabMemory((memory) => rememberAnimalTab(memory, section, search));
    }
  }, [section, search]);
  const changeListState = (state: AnimalListState) => {
    onSearchChange({ section, ...state });
  };
  const buildAnimalPreset = () => {
    if (!animalSection) return "";
    const params = new URLSearchParams();
    if (search.archived) params.set("archived", "true");
    if (search.status !== "all") params.set("status", search.status);
    if (search.missingPhoto) params.set("missingPhoto", "true");
    if (search.combined) params.set("combined", "true");
    if (search.attention) params.set("attention", search.attention);
    return params.toString();
  };
  const restoreAnimalPreset = (preset: string) => {
    if (!animalSection) return;
    const parsed = parseAdminListSearch({
      ...Object.fromEntries(new URLSearchParams(preset)),
      section: animalSection,
      page: 1,
    });
    onSearchChange(parsed);
  };
  const { data: identity } = useQuery(adminIdentityQueryOptions());
  const canViewSupporters =
    identity != null && canRoleAccessAdminArea(identity.admin.role, "supporters");
  const canReviewPledges =
    identity != null && canRoleAccessAdminArea(identity.admin.role, "sponsorshipReview");
  const [sponsorView, setSponsorView] = useState<"animals" | "pledges">("animals");
  const showPledgeReview = section === "sponsor" && canReviewPledges && sponsorView === "pledges";

  const missingPhoto = search.missingPhoto === true;
  const animalsQuery = useQuery({
    queryKey: ["admin-animals", section, identity?.admin.id, search],
    queryFn: ({ signal }) =>
      fetchAdminJson<{ animals: Animal[]; total: number; page: number }>(
        `/api/admin/animals/list?${new URLSearchParams({ section, q: search.q, archived: String(search.archived), status: search.status, page: String(search.page), missingPhoto: String(missingPhoto), ...(search.combined && { combined: "true" }), ...(search.attention && { attention: search.attention }) })}`,
        { signal },
      ),
    enabled: identity != null && isAnimalSection && !showPledgeReview,
  });

  // A failed query also yields no rows, so `?? []` alone would render an outage
  // as the "No results" empty state -- telling the operator this section is empty
  // when in fact nothing was read.
  const animals = animalsQuery.data?.animals ?? [];
  const isLoading = identity == null || animalsQuery.isLoading;
  // Offline, React Query pauses a new read instead of failing it: it is neither loading nor
  // in error and has no data, so the table used to show the "no records" empty state for a
  // section it never read (BUG-32). Show the network failure instead; the read resumes on
  // its own when the connection returns.
  const pausedWithoutData =
    animalsQuery.fetchStatus === "paused" && animalsQuery.data === undefined;

  return (
    <div className="min-w-0 space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 tabIndex={-1} className="text-xl font-bold">
          {search.combined
            ? dashboard.photos
            : animalSection
              ? page.animalHeadings[animalSection]
              : copy.dashboard.title[section]}
        </h1>
        {section === "payments" ? (
          canViewSupporters ? (
            <Link
              to="/admin/supporters"
              className="min-h-11 rounded border border-[var(--color-border)] px-3 py-2 text-sm font-medium text-[var(--color-panel)] hover:bg-[var(--color-primary-highlight)]"
            >
              {copy.dashboard.supporters}
            </Link>
          ) : null
        ) : section !== "applications" ? (
          <Link
            to="/admin/animals/new"
            search={editorSearch}
            className="inline-flex min-h-11 items-center rounded-lg bg-[var(--color-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--color-primary-hover)]"
          >
            + {copy.dashboard.addNew}
          </Link>
        ) : null}
      </div>
      {animalSection && (
        <SavedFilterControls
          screen={`animals-${animalSection}`}
          actorId={identity?.admin.authUserId}
          buildPreset={buildAnimalPreset}
          onRestore={restoreAnimalPreset}
        />
      )}
      {animalSection ? (
        <>
          <p className="max-w-2xl text-sm text-[var(--color-text-muted)]">
            {page.animalDescriptions[animalSection]}
          </p>
          <nav
            aria-label={page.animalCategories}
            className="flex max-w-full gap-2 overflow-x-auto border-b border-[var(--color-border)] pb-2"
          >
            {(["cat", "dog", "sponsor"] as const).map((tab) => (
              <Link
                key={tab}
                to="/admin"
                search={{
                  section: tab,
                  ...(tab === section ? search : (tabMemory[tab] ?? animalListDefaults)),
                }}
                aria-current={section === tab ? "page" : undefined}
                className={`inline-flex min-h-11 shrink-0 items-center rounded-lg px-4 py-2 text-sm font-medium ${section === tab ? "bg-[var(--color-primary)] text-white" : "text-[var(--color-panel)] hover:bg-[var(--color-primary-highlight)]"}`}
              >
                {page.animalTabs[tab]}
              </Link>
            ))}
          </nav>
          {section === "sponsor" && canReviewPledges ? (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSponsorView("animals")}
                aria-pressed={sponsorView === "animals"}
                className={
                  sponsorView === "animals"
                    ? "min-h-11 rounded border border-[var(--color-panel)] bg-[var(--color-panel)] px-3 py-2 text-sm font-medium text-white"
                    : "min-h-11 rounded border border-[var(--color-border)] px-3 py-2 text-sm font-medium text-[var(--color-panel)] hover:bg-[var(--color-primary-highlight)]"
                }
              >
                {copy.dashboard.sponsorViewAnimals}
              </button>
              <button
                type="button"
                onClick={() => setSponsorView("pledges")}
                aria-pressed={sponsorView === "pledges"}
                className={
                  sponsorView === "pledges"
                    ? "min-h-11 rounded border border-[var(--color-panel)] bg-[var(--color-panel)] px-3 py-2 text-sm font-medium text-white"
                    : "min-h-11 rounded border border-[var(--color-border)] px-3 py-2 text-sm font-medium text-[var(--color-panel)] hover:bg-[var(--color-primary-highlight)]"
                }
              >
                {copy.dashboard.sponsorViewPledges}
              </button>
            </div>
          ) : null}
        </>
      ) : null}

      {section === "payments" ? (
        <Suspense fallback={<p role="status">{copy.common.loading}</p>}>
          <PaymentsPanel />
        </Suspense>
      ) : section === "applications" ? (
        <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
          <h2 className="text-lg font-semibold text-[var(--color-panel)]">
            {copy.dashboard.applicationsMovedTitle}
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-[var(--color-text-muted)]">
            {copy.dashboard.applicationsMovedDescription}
          </p>
          <Link
            to="/admin/applications"
            className="mt-4 inline-flex items-center rounded border border-[var(--color-border)] px-3 py-2 text-sm font-medium text-[var(--color-panel)] hover:bg-[var(--color-primary-highlight)]"
          >
            {copy.dashboard.openAdoptionCases}
          </Link>
        </section>
      ) : showPledgeReview ? (
        <Suspense fallback={<p role="status">{copy.common.loading}</p>}>
          <PledgeReviewLane />
        </Suspense>
      ) : (
        <>
          {search.backlog === "media" ? (
            <MediaRepairFocus />
          ) : search.backlog === "photo" ? (
            <PhotoBacklog />
          ) : (
            <>
              {typeof window !== "undefined" &&
                window.location.hash === "#media-repairs" &&
                identity?.admin.role === "admin" && (
                  <section id="media-repairs">
                    <MediaRepairQueue />
                  </section>
                )}
              {missingPhoto && animalsQuery.isSuccess ? (
                <p
                  role="status"
                  className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-3 text-sm text-[var(--color-panel)]"
                >
                  {page.missingPhotoNotice(animalsQuery.data?.total ?? 0)}
                </p>
              ) : null}
              {section === "cat" || section === "dog" ? <AnimalPhotoFramingPanel /> : null}
              <AnimalsTable
                key={section}
                showAttention={isAnimalSection}
                editorSearch={editorSearch}
                animals={animals}
                missingPhotoLabel={page.missingPhoto}
                serverTotal={animalsQuery.data?.total}
                state={search}
                onStateChange={changeListState}
                resultsState={
                  isLoading
                    ? { kind: "loading" }
                    : animalsQuery.isError
                      ? {
                          kind: "error",
                          error: animalsQuery.error,
                          onRetry: () => void animalsQuery.refetch(),
                          retrying: animalsQuery.isFetching,
                        }
                      : pausedWithoutData
                        ? {
                            kind: "error",
                            error: new AdminHttpError("Offline", null),
                            onRetry: () => void animalsQuery.refetch(),
                            retrying: false,
                          }
                        : { kind: "ready" }
                }
                onDeleted={() => queryClient.invalidateQueries({ queryKey: ["admin-animals"] })}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
