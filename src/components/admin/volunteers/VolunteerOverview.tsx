import { VolunteerPageHeading } from "../VolunteerPageHeading";
import { VolunteerLink } from "./VolunteerLink";
import { volunteerQueryKeys } from "../../../lib/volunteers/queryKeys";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowRight, CalendarDays, ClipboardCheck, UserRoundSearch, Users } from "lucide-react";
import { fetchAdminJson } from "../../../lib/admin/http";
import { canRoleAccessAdminArea } from "../../../lib/admin/access";
import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import {
  applyRetriedOverviewStats,
  failedOverviewStats,
  hongKongDayRange,
  type OverviewData,
} from "../../../lib/volunteers/overview";
import { volunteerAdminErrorMessage } from "../../../lib/volunteers/adminErrors";
import type { SessionCoverage } from "../../../lib/volunteers/sessionCoverage";
import { useAdminLanguage } from "../adminI18n";
import { pickAdminCopy } from "../i18n/copy";
import { isNamedShelter, volunteerCommonCopy } from "./volunteerCommonCopy";
import { volunteerFormatCopy } from "./volunteerFormatCopy";
import { volunteerOverviewCopy } from "./volunteerOverviewCopy";
import { LoadFailure } from "../LoadFailure";
import { VolunteerHourlyRetry } from "./VolunteerHourlyRetry";
import type { Row } from "./activityWorkspaceTypes";
type TodayActivity = Pick<
  Row,
  | "id"
  | "title"
  | "starts_at"
  | "ends_at"
  | "location"
  | "status"
  | "policy_version_id"
  | "approved"
  | "capacity"
  | "shortages"
>;
function CoverageCard({ label, coverage }: { label: string; coverage: SessionCoverage }) {
  const { language } = useAdminLanguage();
  const copy = pickAdminCopy(volunteerOverviewCopy, language);
  const format = pickAdminCopy(volunteerFormatCopy, language);
  /** A count of sessions or days; a figure the server could not work out shows nothing. */
  const figure = (value: number | null) => (value === null ? null : format.number(value));
  return (
    <article className="rounded-lg border border-[var(--color-border)] p-4">
      <h3 className="font-bold">{label}</h3>
      <p className="mt-1 text-sm">{copy.states[coverage.state]}</p>
      {coverage.scheduledSlots !== null ? (
        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <div>
            <dt>{copy.figures.scheduled}</dt>
            <dd className="font-semibold tabular-nums">{figure(coverage.scheduledSlots)}</dd>
          </div>
          <div>
            <dt>{copy.figures.published}</dt>
            <dd className="font-semibold tabular-nums">{figure(coverage.publishedSlots)}</dd>
          </div>
          <div>
            <dt>{copy.figures.unpublished}</dt>
            <dd className="font-semibold tabular-nums">{figure(coverage.unpublishedSlots)}</dd>
          </div>
          <div>
            <dt>{copy.figures.missing}</dt>
            <dd className="font-semibold tabular-nums">{figure(coverage.missingSlots)}</dd>
          </div>
          <div>
            <dt>{copy.figures.offDays}</dt>
            <dd className="font-semibold tabular-nums">{figure(coverage.offDays)}</dd>
          </div>
          <div>
            <dt>{copy.figures.inapplicableDays}</dt>
            <dd className="font-semibold tabular-nums">{figure(coverage.inapplicableDays)}</dd>
          </div>
        </dl>
      ) : null}
      <p className="mt-3 text-sm">
        {coverage.nextApprovedAt
          ? copy.nextPublished(format.coverageDate(coverage.nextApprovedAt))
          : copy.noNextDate}
      </p>
      {coverage.blockers.length ? (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
          {coverage.blockers.slice(0, 5).map((blocker) => (
            <li key={blocker.date + blocker.templateKey}>
              {copy.blocker(
                format.day(blocker.date),
                blocker.policyName,
                copy.blockerReasons[blocker.reason],
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}

/** What a count card shows: an ellipsis while it loads, the figure, or a dash when there is none. */
function countText(
  loading: boolean,
  count: number | null | undefined,
  number: (value: number) => string,
) {
  if (loading) return "…";
  return typeof count === "number" ? number(count) : "—";
}

export function VolunteerOverview() {
  const { language } = useAdminLanguage();
  const copy = pickAdminCopy(volunteerOverviewCopy, language);
  const common = pickAdminCopy(volunteerCommonCopy, language);
  const format = pickAdminCopy(volunteerFormatCopy, language);
  const [centre, setCentre] = useState("all");
  const range = hongKongDayRange(new Date());
  const cache = useQueryClient();
  const { data: identity } = useQuery(adminIdentityQueryOptions());
  const canManagePolicy = Boolean(
    identity?.admin && canRoleAccessAdminArea(identity.admin.role, "volunteerPolicyManagement"),
  );
  const statsKey = volunteerQueryKeys.key("overview", range.date, centre);
  const stats = useQuery({
    queryKey: statsKey,
    queryFn: ({ signal }) =>
      fetchAdminJson<OverviewData>(
        "/api/admin/volunteers/overview?" + new URLSearchParams({ centre }),
        { signal },
      ),
    staleTime: 30_000,
    refetchInterval: 30000,
  });
  const retryStats = useMutation({
    mutationFn: async () => {
      const previous = cache.getQueryData<OverviewData>(statsKey);
      if (!previous) return;
      const generation = cache.getQueryState(statsKey)?.dataUpdateCount;
      const selected = failedOverviewStats(previous.counts);
      if (!selected.length) return;
      const update = await cache.fetchQuery({
        queryKey: [...statsKey, "retry", ...selected],
        queryFn: ({ signal }) =>
          fetchAdminJson<OverviewData>(
            "/api/admin/volunteers/overview?" +
              new URLSearchParams({ centre, stats: selected.join(",") }),
            { signal },
          ),
        staleTime: 0,
        gcTime: 0,
        retry: false,
      });
      cache.setQueryData<OverviewData>(statsKey, (current) =>
        applyRetriedOverviewStats(current, update, selected, {
          previous,
          unchanged: cache.getQueryState(statsKey)?.dataUpdateCount === generation,
        }),
      );
    },
  });
  const calendar = useQuery({
    queryKey: volunteerQueryKeys.key("calendarSummary", range.from, range.until),
    queryFn: ({ signal }) =>
      fetchAdminJson<{ activities: TodayActivity[]; truncated?: boolean }>(
        "/api/admin/volunteers/calendar?" +
          new URLSearchParams({ from: range.from, until: range.until }),
        { signal },
      ),
    staleTime: 30_000,
    refetchInterval: 30000,
  });
  const cards = [
    {
      key: "pendingProfiles" as const,
      href: "/admin/volunteers/people?status=pending",
      icon: UserRoundSearch,
    },
    {
      key: "pendingRegistrations" as const,
      href: "/admin/volunteers/tasks?pending_scope=all",
      icon: ClipboardCheck,
    },
    {
      key: "todayActivities" as const,
      href: "/admin/volunteers/calendar",
      icon: CalendarDays,
    },
  ];
  const activities = calendar.data?.activities.filter((a) => a.status === "published") ?? [];
  const centres = stats.data?.coverage?.centres ?? [];
  const unnamedCentres = centres.filter((key) => !isNamedShelter(key));
  const needsSchedulingSetup = stats.data?.coverage?.next30.state === "no_approved_policy";
  const schedulingUnavailable =
    stats.data?.coverage === null || stats.data?.coverage?.next30.state === "unavailable";
  const awaitingFirstSession =
    stats.data?.coverage?.next30.state === "attention" &&
    stats.data.coverage.next30.publishedSlots === 0 &&
    (stats.data.coverage.next30.scheduledSlots ?? 0) > 0;
  const firstMissingSession = stats.data?.coverage?.next30.blockers.find(
    (blocker) => blocker.reason === "missing",
  );
  const shiftPreviewHref = firstMissingSession
    ? `/admin/volunteers/settings?${new URLSearchParams({
        template: firstMissingSession.templateKey,
        shift_date: firstMissingSession.date,
      })}#shift-publication`
    : "/admin/volunteers/settings#shift-publication";
  const jobHealth = stats.data?.runtimeHealth && (
    <section
      role={stats.data.runtimeHealth.state === "degraded" ? "alert" : "status"}
      className={
        stats.data.runtimeHealth.state === "healthy"
          ? "flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm"
          : "rounded-lg border border-[var(--color-warning)] bg-[var(--color-warning-highlight)] p-4"
      }
    >
      {stats.data.runtimeHealth.state === "healthy" ? (
        <>
          <p className="flex items-center gap-2 font-medium text-[var(--color-panel)]">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--color-success)]" aria-hidden />
            <span>{copy.jobHealth.title}</span>
            <span aria-hidden>·</span>
            <span>{copy.jobHealth.healthy}</span>
          </p>
          {stats.data.runtimeHealth.lastSuccessAt && (
            <p className="text-xs text-[var(--color-text-muted)]">
              {copy.jobHealth.lastSuccess(
                format.sessionTime(stats.data.runtimeHealth.lastSuccessAt),
              )}
            </p>
          )}
        </>
      ) : (
        <>
          <h2 className="font-bold">{copy.jobHealth.title}</h2>
          <p>{copy.jobHealth[stats.data.runtimeHealth.state]}</p>
        </>
      )}
      {stats.data.runtimeHealth.state === "degraded" && (
        <>
          {stats.data.runtimeHealth.expiredLease ? <p>{copy.jobHealth.expiredLease}</p> : null}
          {stats.data.runtimeHealth.consecutiveFailures >= 2 ? (
            <p>{copy.jobHealth.failures(stats.data.runtimeHealth.consecutiveFailures)}</p>
          ) : stats.data.runtimeHealth.consecutiveFailures === 1 ? (
            <p>{copy.jobHealth.singleFailure}</p>
          ) : stats.data.runtimeHealth.expiredLease ? null : (
            <p>{copy.jobHealth.stale}</p>
          )}
        </>
      )}
      {stats.data.runtimeHealth.state !== "healthy" && stats.data.runtimeHealth.lastSuccessAt && (
        <p>
          {copy.jobHealth.lastSuccess(format.sessionTime(stats.data.runtimeHealth.lastSuccessAt))}
        </p>
      )}
      {stats.data.runtimeHealth.state !== "healthy" && stats.data.runtimeHealth.lastFailureAt && (
        <p>
          {copy.jobHealth.lastFailure(format.sessionTime(stats.data.runtimeHealth.lastFailureAt))}
        </p>
      )}
      {stats.data.runtimeHealth.state !== "healthy" && stats.data.runtimeHealth.diagnostic && (
        <>
          {stats.data.runtimeHealth.diagnostic.since && (
            <p>
              {copy.jobHealth.failureSince(
                format.sessionTime(stats.data.runtimeHealth.diagnostic.since),
              )}
            </p>
          )}
          <p className="break-all">
            {stats.data.runtimeHealth.diagnostic.code
              ? copy.jobHealth.code(stats.data.runtimeHealth.diagnostic.code)
              : copy.jobHealth.noCode}
          </p>
          {stats.data.runtimeHealth.diagnostic.stage && (
            <p>
              {copy.jobHealth.stage(
                copy.jobHealth.stages[stats.data.runtimeHealth.diagnostic.stage],
              )}
            </p>
          )}
        </>
      )}
      <VolunteerHourlyRetry candidate={stats.data.runtimeHealth.retryCandidate} />
    </section>
  );
  return (
    <section className="space-y-6">
      <VolunteerPageHeading pageId="overview">
        <div>
          <p className="text-sm text-[var(--color-text-muted)]">
            {format.day(stats.data?.date ?? range.date)} · {copy.hongKongTime}
          </p>
          <h1 className="text-2xl font-bold">{copy.title}</h1>
          <p className="mt-2 text-[var(--color-text-muted)]">{copy.intro}</p>
        </div>
        <VolunteerLink
          href="/admin/volunteers/people"
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--color-primary)] px-4 text-[var(--color-primary-foreground)]"
        >
          <UserRoundSearch size={18} />
          {copy.findVolunteer}
        </VolunteerLink>
      </VolunteerPageHeading>
      <div className="grid gap-4 sm:grid-cols-3">
        {cards.map((card) => {
          const count = stats.data?.counts[card.key];
          return (
            <VolunteerLink
              key={card.key}
              href={card.href}
              className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5"
            >
              <card.icon size={22} className="mb-4 text-[var(--color-primary)]" />
              <p className="text-sm font-semibold">{copy.cards[card.key].label}</p>
              <p className="my-2 text-3xl font-bold tabular-nums">
                {countText(stats.isLoading, count, format.number)}
              </p>
              <p className="text-xs text-[var(--color-text-muted)]">
                {count === null ? copy.cardUnavailable : copy.cards[card.key].hint}
              </p>
            </VolunteerLink>
          );
        })}
      </div>
      {stats.error ? (
        <LoadFailure
          error={stats.error}
          onRetry={() => void stats.refetch()}
          title={copy.statsFailed}
          retryLabel={copy.retryStats}
        />
      ) : stats.data && failedOverviewStats(stats.data.counts).length > 0 ? (
        <div role="alert">
          {copy.statsFailed}
          <button
            onClick={() => retryStats.mutate()}
            disabled={retryStats.isPending}
            className="min-h-11 px-3 underline"
          >
            {copy.retryStats}
          </button>
          {retryStats.error && <p>{volunteerAdminErrorMessage(retryStats.error, language)}</p>}
        </div>
      ) : null}
      {needsSchedulingSetup || awaitingFirstSession ? (
        <section
          aria-label={needsSchedulingSetup ? copy.setup.title : copy.setup.waitingTitle}
          className="rounded-lg border border-[var(--color-warning)] bg-[var(--color-warning-highlight)] p-4"
        >
          <h2 className="font-bold">
            {needsSchedulingSetup ? copy.setup.title : copy.setup.waitingTitle}
          </h2>
          <p className="mt-1 text-sm">
            {needsSchedulingSetup ? copy.setup.description : copy.setup.waitingDescription}
          </p>
          {canManagePolicy ? (
            <VolunteerLink
              href={needsSchedulingSetup ? "/admin/volunteers/settings" : shiftPreviewHref}
              className="inline-block min-h-11 py-2 text-sm font-medium underline"
            >
              {needsSchedulingSetup ? copy.coverage.policyLink : copy.setup.previewSession}
            </VolunteerLink>
          ) : (
            <p className="mt-2 text-sm">
              {needsSchedulingSetup ? copy.setup.staffAction : copy.setup.waitingStaffAction}
            </p>
          )}
        </section>
      ) : null}
      {schedulingUnavailable ? (
        <p role="status" className="rounded-lg border border-[var(--color-border)] p-4 text-sm">
          {copy.coverage.unavailable}
        </p>
      ) : null}
      <details className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
        <summary className="min-h-11 cursor-pointer content-center text-lg font-bold">
          {copy.coverage.title}
        </summary>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <p className="text-sm text-[var(--color-text-muted)]">{copy.coverage.hint}</p>
          {centres.length > 0 ? (
            <label className="text-sm">
              {copy.coverage.location}
              <select
                className="ml-2 min-h-11 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2"
                value={centre}
                onChange={(event) => setCentre(event.target.value)}
              >
                <option value="all">{copy.coverage.allLocations}</option>
                {centres.map((key) => (
                  <option key={key} value={key}>
                    {common.shelterName(key, {
                      position: unnamedCentres.indexOf(key) + 1,
                      total: unnamedCentres.length,
                    })}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        {stats.isLoading ? (
          <p role="status" className="mt-4">
            {copy.coverage.loading}
          </p>
        ) : stats.data?.coverage ? (
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <CoverageCard label={copy.coverage.next14} coverage={stats.data.coverage.next14} />
            <CoverageCard label={copy.coverage.next30} coverage={stats.data.coverage.next30} />
          </div>
        ) : (
          <p role="status" className="mt-4">
            {copy.coverage.unavailable}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-4 text-sm">
          <VolunteerLink className="min-h-11 py-2 underline" href="/admin/volunteers/activities">
            {copy.coverage.generateLink}
          </VolunteerLink>
          {canManagePolicy && !needsSchedulingSetup && !awaitingFirstSession ? (
            <VolunteerLink className="min-h-11 py-2 underline" href="/admin/volunteers/settings">
              {copy.coverage.policyLink}
            </VolunteerLink>
          ) : null}
        </div>
      </details>
      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">{copy.today.title}</h2>
            <p className="text-sm text-[var(--color-text-muted)]">{copy.today.hint}</p>
          </div>
          <VolunteerLink
            href="/admin/volunteers/calendar"
            className="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm underline"
          >
            {copy.today.openCalendar}
            <ArrowRight size={16} />
          </VolunteerLink>
        </div>
        {calendar.isLoading && <p role="status">{copy.today.loading}</p>}
        {calendar.error && (
          <LoadFailure
            error={calendar.error}
            onRetry={() => void calendar.refetch()}
            title={copy.today.loadFailed}
            retryLabel={copy.today.reload}
          />
        )}
        {calendar.data?.truncated && <p role="status">{copy.today.truncated}</p>}
        {calendar.isSuccess && activities.length === 0 && (
          <div className="py-8 text-center">
            <CalendarDays className="mx-auto mb-3 text-[var(--color-text-muted)]" />
            <p>{copy.today.empty}</p>
            <VolunteerLink
              href="/admin/volunteers/activities"
              className="inline-block py-3 underline"
            >
              {copy.today.viewActivities}
            </VolunteerLink>
          </div>
        )}
        <div className="grid gap-3 lg:grid-cols-2">
          {activities.map((a) => (
            <article key={a.id} className="rounded-lg border border-[var(--color-border)] p-4">
              <p className="text-sm font-semibold text-[var(--color-primary)]">
                {format.clock(a.starts_at)}–
                {a.ends_at ? format.clock(a.ends_at) : copy.today.timeTbc}
              </p>
              <h3 className="mt-1 font-bold">{a.title}</h3>
              <p className="text-sm text-[var(--color-text-muted)]">{a.location}</p>
              <p className="mt-3 flex items-center gap-2 text-sm">
                <Users size={16} />
                {copy.today.confirmed(a.approved, a.capacity)}
              </p>
              {!a.policy_version_id ? (
                <p className="mt-2 text-sm">{copy.today.noPolicy}</p>
              ) : a.shortages.length ? (
                <p className="mt-2 text-sm text-[var(--color-warning)]">
                  {a.shortages
                    .map((s) => copy.today.shortage(s.role, s.missing))
                    .join(copy.today.shortageSeparator)}
                </p>
              ) : (
                <p className="mt-2 text-sm">{copy.today.minimumMet}</p>
              )}
              <VolunteerLink
                href={`/admin/volunteers/calendar?date_scope=custom&from=${range.date}&until=${range.date}&selected=${encodeURIComponent(a.id)}`}
                className="mt-2 inline-block min-h-11 py-2 text-sm underline"
              >
                {copy.today.viewSession}
              </VolunteerLink>
            </article>
          ))}
        </div>
      </section>
      {jobHealth}
      <div className="grid gap-4 sm:grid-cols-2">
        <VolunteerLink
          href="/admin/volunteers/people"
          className="rounded-xl border border-[var(--color-border)] p-5"
        >
          <h2 className="font-bold">{copy.links.findTitle}</h2>
          <p className="mt-2 text-sm text-[var(--color-text-muted)]">{copy.links.findText}</p>
        </VolunteerLink>
        <VolunteerLink
          href="/admin/volunteers/tasks"
          className="rounded-xl border border-[var(--color-border)] p-5"
        >
          <h2 className="font-bold">{copy.links.followTitle}</h2>
          <p className="mt-2 text-sm text-[var(--color-text-muted)]">{copy.links.followText}</p>
        </VolunteerLink>
      </div>
    </section>
  );
}
