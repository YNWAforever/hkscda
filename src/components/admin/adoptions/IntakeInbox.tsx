import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ExternalLink, Inbox, RefreshCw, SlidersHorizontal } from "lucide-react";
import { useMemo, useState } from "react";

import type {
  AdoptionIntakeItem,
  AdoptionIntakeLane,
  AdoptionIntakeUrgency,
} from "../../../lib/adoptions/types";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Switch } from "../../ui/switch";
import { useAdminPageCopy } from "../adminPageCopy";
import { LoadFailure, STAT_UNAVAILABLE } from "../LoadFailure";
import { StatusPill, type StatusTone } from "../StatusBadge";
import { fetchCoordinatorJson } from "./api";
import { readJointAdoption } from "../../../lib/adoptions/jointAdoption";
import { useAdminCopy } from "../i18n/copy";
import { finalizationCopy } from "./copy";
import { formatFallback } from "./caseWorkflowLogic";
import { adoptionFormatCopy } from "./formatCopy";
import { buildIntakeSearchParams, intakeUrgencyLabel } from "./intakeInboxLogic";

type IntakeItemsResponse = {
  items: AdoptionIntakeItem[];
  total: number;
};

type LaneFilter = "all" | AdoptionIntakeLane;

const LANE_FILTERS: LaneFilter[] = [
  "all",
  "new_adoption_application",
  "photos_to_review",
  "visit_followup",
  "needs_followup",
];

const URGENCY_TONES: Record<AdoptionIntakeUrgency, StatusTone> = {
  normal: "neutral",
  high: "warning",
  overdue: "danger",
};

const EMPTY_ITEMS: AdoptionIntakeItem[] = [];
const PAGE_SIZE = 25;

function laneValue(lane: LaneFilter): AdoptionIntakeLane | undefined {
  return lane === "all" ? undefined : lane;
}

function summaryLine(
  item: AdoptionIntakeItem,
  labels: { rankedAnimals: string; photos: string },
  jointRequest: (names: string) => string,
) {
  const parts: string[] = [];
  const rankedAnimals = item.summary.rankedAnimals ?? [];
  const joint = readJointAdoption(item.summary.jointAdoption);

  if (joint) {
    const names = joint.animalIds.map(
      (id) => rankedAnimals.find((animal) => animal.animalId?.toLowerCase() === id)?.animalName,
    );
    parts.push(
      jointRequest(
        names.every(Boolean)
          ? names.join(" / ")
          : item.summary.animalName || joint.animalIds.join(" / "),
      ),
    );
  } else if (rankedAnimals.length > 0) {
    parts.push(
      `${labels.rankedAnimals}: ${rankedAnimals
        .map((animal) => `#${animal.rank} ${animal.animalName}`)
        .join(", ")}`,
    );
  } else if (item.summary.animalName) {
    parts.push(item.summary.animalName);
  }
  if (typeof item.summary.photoCount === "number") {
    parts.push(`${labels.photos}: ${item.summary.photoCount}`);
  }

  return parts.join(" · ");
}

function visitSummary(visit: Record<string, unknown> | undefined) {
  if (!visit) return "";
  return Object.entries(visit)
    .filter(([, value]) => value !== null && value !== undefined && value !== "")
    .map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(", ") : String(value)}`)
    .join(" · ");
}

export function IntakeInbox() {
  const { language, pageCopy } = useAdminPageCopy();
  const copy = pageCopy.intakeInbox;
  const { jointRequest } = useAdminCopy(finalizationCopy);
  const [lane, setLane] = useState<LaneFilter>("all");
  const [openOnly, setOpenOnly] = useState(true);
  const [page, setPage] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const searchParams = useMemo(
    () =>
      buildIntakeSearchParams({
        lane: laneValue(lane),
        openOnly,
        page,
        pageSize: PAGE_SIZE,
      }),
    [lane, openOnly, page],
  );

  const { data, error, isLoading, isFetching, refetch } = useQuery<IntakeItemsResponse, Error>({
    queryKey: ["adoption-intake-items", searchParams.toString()],
    queryFn: () =>
      fetchCoordinatorJson<IntakeItemsResponse>(
        `/api/admin/adoptions/intake/items?${searchParams}`,
      ),
  });

  const items = data?.items ?? EMPTY_ITEMS;
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const activeFilters = (lane === "all" ? 0 : 1) + (openOnly ? 0 : 1);

  const filterControls = (
    <>
      <div className="flex flex-wrap gap-2">
        {LANE_FILTERS.map((option) => {
          const selected = option === lane;
          return (
            <Button
              key={option}
              type="button"
              size="sm"
              variant={selected ? "default" : "outline"}
              aria-pressed={selected}
              onClick={() => {
                setLane(option);
                setPage(1);
              }}
            >
              {option === "all" ? copy.allLanes : copy.lanes[option]}
            </Button>
          );
        })}
      </div>
      <label className="flex min-h-11 items-center justify-between gap-3 rounded-md border border-[var(--color-border)] px-3 text-sm text-[var(--color-panel)]">
        <span>{copy.openOnly}</span>
        <Switch
          checked={openOnly}
          onCheckedChange={(checked) => {
            setOpenOnly(checked);
            setPage(1);
          }}
          aria-label={copy.openOnlyLabel}
        />
      </label>
    </>
  );

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[var(--color-panel)] sm:text-2xl">{copy.title}</h1>
          <p className="text-sm text-[var(--color-text-muted)]">{copy.subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="md:hidden"
            aria-expanded={filtersOpen}
            aria-controls="intake-inbox-filters"
            onClick={() => setFiltersOpen((current) => !current)}
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden />
            {filtersOpen ? copy.hideFilters : copy.showFilters}
            {activeFilters > 0 && (
              <span className="rounded-full bg-[var(--color-primary-highlight)] px-1.5 text-xs text-[var(--color-primary)]">
                {activeFilters}
              </span>
            )}
          </Button>
          <Button type="button" variant="outline" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className="h-4 w-4" aria-hidden />
            {pageCopy.common.refresh}
          </Button>
        </div>
      </div>

      <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
        <div
          id="intake-inbox-filters"
          className={`${filtersOpen ? "flex" : "hidden"} flex-wrap items-center justify-between gap-3 p-3 md:flex`}
        >
          {filterControls}
        </div>
      </section>

      <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
        <div className="flex min-h-14 items-center justify-between gap-3 border-b border-[var(--color-border)] px-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-panel)]">
            <Inbox className="h-4 w-4" />
            <span aria-live="polite" aria-atomic="true">
              {error ? STAT_UNAVAILABLE : pageCopy.common.totalCount(total)}
            </span>
          </div>
          {isFetching && (
            <span className="text-xs text-[var(--color-text-muted)]">
              {pageCopy.common.loading}
            </span>
          )}
        </div>

        {isLoading ? (
          <div className="space-y-3 p-4">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="h-20 rounded bg-[var(--color-lavender)]" />
            ))}
          </div>
        ) : error ? (
          <LoadFailure
            error={error}
            onRetry={() => void refetch()}
            title={copy.loadError}
            className="border-0"
          />
        ) : items.length === 0 ? (
          <div className="px-4 py-8 text-sm text-[var(--color-text-muted)]">{copy.empty}</div>
        ) : (
          <div className="divide-y divide-[var(--color-border)]">
            {items.map((item) => {
              const applicantName = item.summary.applicantName ?? item.publicApplicationId;
              const line = summaryLine(item, copy, jointRequest);
              const visit = visitSummary(item.summary.visit);

              return (
                <article
                  key={item.id}
                  className="grid gap-2 px-4 py-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant="outline"
                        className="border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-panel)]"
                      >
                        {copy.lanes[item.lane]}
                      </Badge>
                      <StatusPill tone={URGENCY_TONES[item.urgency]}>
                        {intakeUrgencyLabel(item.urgency, language)}
                      </StatusPill>
                      {item.resolvedAt && <StatusPill tone="success">{copy.resolved}</StatusPill>}
                    </div>
                    <div>
                      <h2 className="text-base font-semibold text-[var(--color-panel)]">
                        {applicantName}
                      </h2>
                      <p className="text-sm text-[var(--color-text-muted)]">
                        {line || formatFallback(null)}
                      </p>
                      {visit && (
                        <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                          {copy.visit}: {visit}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--color-text-muted)] lg:flex-col lg:items-end lg:gap-1">
                    <div className="whitespace-nowrap">
                      {copy.due}:{" "}
                      <span className="font-medium text-[var(--color-panel)]">
                        {adoptionFormatCopy[language].listDay(item.dueAt)}
                      </span>
                    </div>
                    <div className="whitespace-nowrap">
                      {copy.created}: {adoptionFormatCopy[language].listDay(item.createdAt)}
                    </div>
                    {item.adoptionCaseId ? (
                      <Button type="button" variant="outline" size="sm" asChild>
                        <Link
                          to="/admin/applications/$id"
                          params={{ id: item.adoptionCaseId }}
                          className="gap-2"
                        >
                          {copy.viewCase}
                          <ExternalLink className="h-4 w-4" />
                        </Link>
                      </Button>
                    ) : (
                      <span className="text-xs text-[var(--color-text-muted)]">{copy.noCase}</span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
        {totalPages > 1 && (
          <div className="flex items-center justify-end gap-2 border-t border-[var(--color-border)] px-4 py-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1 || isFetching}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              {pageCopy.common.previous}
            </Button>
            <span className="text-xs text-[var(--color-text-muted)]">
              {pageCopy.common.pageOf(page, totalPages)}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page >= totalPages || isFetching}
              onClick={() => setPage((current) => current + 1)}
            >
              {pageCopy.common.next}
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
