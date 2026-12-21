import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import type { AdminRole } from "../../../lib/admin/access";
import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import {
  groupSetupHealthChecks,
  isSetupHealthCheckId,
  isSetupHealthTaskCheckId,
  SETUP_HEALTH_SECTION_ORDER,
  type SetupHealthCheck,
  type SetupHealthCheckId,
  type SetupHealthState,
} from "../../../lib/admin/setupHealth";
import { setupHealthQueryOptions } from "../../../lib/admin/setupHealthQuery";
import { taskCardText } from "../../../lib/operations/taskCardText";
import { cn } from "../../../lib/utils";
import { LoadFailure } from "../LoadFailure";
import { StartHereRecoveryCard } from "../onboarding/StartHereRecoveryCard";
import { StatusPill, type StatusTone } from "../StatusBadge";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy } from "../i18n/copy";
import { formatAdminDateTime, formatAdminNumber } from "../i18n/format";
import { Button } from "../../ui/button";
import { volunteerWorkspaceCopy } from "../volunteerWorkspaceCopy";
import { SETTINGS_GROUP_ORDER, settingsDestinationsForRole } from "./settingsCatalog";
import { setupHealthCopy, type SetupHealthCopy } from "./setupHealthCopy";
import { SetupHistorySection } from "./SetupHistorySection";

const STATE_TONE: Record<SetupHealthState, StatusTone> = {
  ok: "success",
  attention: "warning",
  unavailable: "danger",
  info: "info",
};

function checkCopy(id: SetupHealthCheckId, language: "zh" | "en", copy: SetupHealthCopy) {
  return isSetupHealthTaskCheckId(id) ? taskCardText(id, language) : copy.checks[id];
}

function checkValue(
  check: SetupHealthCheck,
  language: "zh" | "en",
  copy: SetupHealthCopy,
): string | null {
  if (isSetupHealthTaskCheckId(check.id)) {
    return typeof check.value === "number" ? formatAdminNumber(check.value, language) : null;
  }
  if (check.id === "volunteer_generation") {
    if (check.state === "unavailable" || typeof check.value !== "number") return null;
    return check.value === 0 ? copy.values.generationOff : copy.values.generationDays(check.value);
  }
  return null;
}

function roleGuide(id: SetupHealthCheckId, role: AdminRole, copy: SetupHealthCopy) {
  const guide = copy.guides[id];
  const override = guide.byRole?.[role];
  return override ? { ...guide, ...override } : guide;
}

export function SetupHealthContent({
  checks,
  role,
  checkedAt,
  onRecheck,
  rechecking = false,
}: {
  checks: SetupHealthCheck[];
  role: AdminRole;
  checkedAt: string | null;
  onRecheck?: (checkId?: SetupHealthCheckId) => void | Promise<void>;
  rechecking?: boolean;
}) {
  const { copy: commonCopy, language } = useAdminLanguage();
  const copy = useAdminCopy(setupHealthCopy);
  const volunteerCopy = useAdminCopy(volunteerWorkspaceCopy);
  const settingsSearchId = useId();
  const handledHash = useRef<string | null>(null);
  const attentionHeadingRef = useRef<HTMLHeadingElement>(null);
  const [hashEvent, setHashEvent] = useState(0);
  const [recheckNotice, setRecheckNotice] = useState<string | null>(null);
  const [recheckFocus, setRecheckFocus] = useState<{
    id: SetupHealthCheckId;
    seq: number;
  } | null>(null);
  const [localRechecking, setLocalRechecking] = useState<SetupHealthCheckId | null>(null);
  const [settingsQuery, setSettingsQuery] = useState("");
  const destinations = settingsDestinationsForRole(role);
  const groups = groupSetupHealthChecks(checks);
  const needsAttention = [...groups.attention, ...groups.unavailable];
  const counts: Record<SetupHealthState, number> = {
    ok: groups.healthy.length,
    attention: groups.attention.length,
    unavailable: groups.unavailable.length,
    info: groups.info.length,
  };

  function destinationLabel(destination: (typeof destinations)[number]) {
    return destination.label.source === "nav"
      ? commonCopy.navItems[destination.label.id]
      : volunteerCopy.pages[destination.label.id].label;
  }

  const destinationRows = destinations.map((destination) => ({
    destination,
    label: destinationLabel(destination),
    description: copy.settings.descriptions[destination.id],
    group: copy.settings.groups[destination.group],
  }));
  const normalizedSettingsQuery = settingsQuery.trim().toLocaleLowerCase();
  const visibleDestinationRows = normalizedSettingsQuery
    ? destinationRows.filter((row) =>
        [row.label, row.description, row.group].some((value) =>
          value.toLocaleLowerCase().includes(normalizedSettingsQuery),
        ),
      )
    : destinationRows;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onHashChange = () => setHashEvent((value) => value + 1);
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const match = /^#setup-check-([a-z0-9_]+)$/.exec(window.location.hash);
    if (!match || !isSetupHealthCheckId(match[1]!)) return;
    if (handledHash.current === window.location.hash) return;
    const targetId = `setup-check-${match[1]}`;
    const target = document.getElementById(targetId);
    if (!target) return;
    handledHash.current = window.location.hash;
    let details = target.closest("details");
    while (details) {
      details.open = true;
      details = details.parentElement?.closest("details") ?? null;
    }
    const frame = window.requestAnimationFrame(() => {
      target.focus({ preventScroll: true });
      target.scrollIntoView?.({ block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [checks, hashEvent]);

  useEffect(() => {
    if (!recheckFocus) return;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(`setup-check-${recheckFocus.id}`);
      const visible =
        target && !target.closest("details:not([open])") && target.getClientRects().length > 0;
      if (visible) target.focus({ preventScroll: true });
      else attentionHeadingRef.current?.focus({ preventScroll: true });
      setRecheckFocus(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [recheckFocus, checks]);

  async function runRecheck(checkId: SetupHealthCheckId) {
    if (!onRecheck || localRechecking) return;
    setRecheckNotice(null);
    setLocalRechecking(checkId);
    try {
      await onRecheck(checkId);
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      setRecheckNotice(copy.actions.rechecked);
      setRecheckFocus((current) => ({ id: checkId, seq: (current?.seq ?? 0) + 1 }));
    } finally {
      setLocalRechecking(null);
    }
  }

  function renderNeedsAttentionCard(check: SetupHealthCheck) {
    const text = checkCopy(check.id, language, copy);
    const value = checkValue(check, language, copy);
    const guide = roleGuide(check.id, role, copy);
    const owner = guide.owner ?? copy.owners[check.id];
    const unavailable = check.state === "unavailable";
    const busy = rechecking || localRechecking !== null;
    return (
      <article
        key={check.id}
        id={`setup-check-${check.id}`}
        tabIndex={-1}
        className={cn(
          "rounded-lg border p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
          unavailable
            ? "border-[var(--color-error)] bg-[var(--color-warning-highlight)]"
            : "border-[var(--color-warning)] bg-[var(--color-warning-highlight)]",
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold uppercase tracking-wide text-[var(--color-text-muted)]">
              {copy.sections[check.section]}
            </p>
            <h3 className="mt-1 text-base font-semibold text-[var(--color-panel)]">{text.label}</h3>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">{text.guidance}</p>
            {unavailable ? (
              <p className="mt-1 text-sm text-[var(--color-warning)]">
                {copy.needsAttention.unavailableNote}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {value ? (
              <span className="text-sm font-bold tabular-nums text-[var(--color-panel)]">
                {value}
              </span>
            ) : null}
            <StatusPill tone={STATE_TONE[check.state]}>{copy.states[check.state]}</StatusPill>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[var(--color-text-muted)]">
            <span className="font-semibold text-[var(--color-panel)]">
              {copy.needsAttention.ownerLabel}:
            </span>{" "}
            {owner}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {onRecheck ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void runRecheck(check.id)}
              >
                {busy ? copy.actions.rechecking : copy.actions.recheck}
              </Button>
            ) : null}
            <a
              href={check.href}
              aria-label={copy.actions.openLabel(text.label)}
              className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--color-primary)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            >
              {copy.actions.open}
            </a>
          </div>
        </div>
        <details className="mt-3 border-t border-[var(--color-border)] pt-2 text-sm">
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]">
            {copy.needsAttention.guideSummary}
          </summary>
          <ol className="mt-1 list-decimal space-y-1 pl-5 text-[var(--color-panel)]">
            {guide.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {guide.note ? (
            <p className="mt-2 text-xs text-[var(--color-text-muted)]">{guide.note}</p>
          ) : null}
        </details>
      </article>
    );
  }

  function renderCompactCheckRow(check: SetupHealthCheck, showOwner: boolean) {
    const text = checkCopy(check.id, language, copy);
    const value = checkValue(check, language, copy);
    const owner = roleGuide(check.id, role, copy).owner ?? copy.owners[check.id];
    return (
      <li
        key={check.id}
        id={`setup-check-${check.id}`}
        tabIndex={-1}
        className="flex flex-wrap items-start justify-between gap-3 p-4 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--color-primary)]"
      >
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-semibold text-[var(--color-panel)]">{text.label}</h4>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">{text.guidance}</p>
          {showOwner ? (
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              <span className="font-semibold text-[var(--color-panel)]">
                {copy.needsAttention.ownerLabel}:
              </span>{" "}
              {owner}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {value ? (
            <span className="text-sm font-bold tabular-nums text-[var(--color-panel)]">
              {value}
            </span>
          ) : null}
          <StatusPill tone={STATE_TONE[check.state]}>{copy.states[check.state]}</StatusPill>
          <a
            href={check.href}
            aria-label={copy.actions.openLabel(text.label)}
            className="inline-flex min-h-11 items-center text-xs font-semibold text-[var(--color-primary)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
          >
            {copy.actions.open}
          </a>
        </div>
      </li>
    );
  }

  return (
    <div className="space-y-5">
      <section aria-labelledby="setup-attention-heading" className="space-y-3">
        <header className="space-y-1">
          <h2
            id="setup-attention-heading"
            ref={attentionHeadingRef}
            tabIndex={-1}
            className="text-lg font-semibold text-[var(--color-panel)]"
          >
            {copy.needsAttention.heading}
          </h2>
          <p className="text-sm text-[var(--color-text-muted)]">
            {copy.needsAttention.description}
          </p>
          {recheckNotice ? (
            <p role="status" className="text-sm font-medium text-[var(--color-success)]">
              {recheckNotice}
            </p>
          ) : null}
        </header>
        {needsAttention.length === 0 ? (
          <div
            role="status"
            className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
          >
            <p className="font-semibold text-[var(--color-panel)]">
              {copy.needsAttention.emptyTitle}
            </p>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              {copy.needsAttention.emptyDetail}
            </p>
          </div>
        ) : (
          <div className="grid gap-3 xl:grid-cols-2">
            {needsAttention.map((check) => renderNeedsAttentionCard(check))}
          </div>
        )}
      </section>

      <section
        aria-label={copy.summary.heading}
        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[var(--color-panel)]">
            {copy.summary.heading}
          </h2>
          {checkedAt ? (
            <p className="text-xs text-[var(--color-text-muted)]">
              {copy.page.lastChecked}: {formatAdminDateTime(checkedAt, language)}
            </p>
          ) : null}
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(["attention", "ok", "info", "unavailable"] as const).map((state) => (
            <div
              key={state}
              className="flex items-center justify-between gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2"
            >
              <dt className="text-sm text-[var(--color-text-muted)]">{copy.summary[state]}</dt>
              <dd className="text-base font-bold tabular-nums text-[var(--color-panel)]">
                {formatAdminNumber(counts[state], language)}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {groups.info.length > 0 ? (
        <section aria-labelledby="setup-info-heading" className="space-y-2">
          <h2 id="setup-info-heading" className="text-lg font-semibold text-[var(--color-panel)]">
            {copy.information.heading}
          </h2>
          <ul className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
            {groups.info.map((check) => renderCompactCheckRow(check, true))}
          </ul>
        </section>
      ) : null}

      {groups.healthy.length > 0 ? (
        <details className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
          <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-lg p-4 text-base font-semibold text-[var(--color-panel)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]">
            <span>{copy.healthy.summary(groups.healthy.length)}</span>
            <StatusPill tone="success">{copy.summary.ok}</StatusPill>
          </summary>
          <div className="space-y-4 border-t border-[var(--color-border)] p-4">
            {SETUP_HEALTH_SECTION_ORDER.map((section) => {
              const sectionChecks = groups.healthy.filter((check) => check.section === section);
              if (sectionChecks.length === 0) return null;
              return (
                <section key={section} className="space-y-2">
                  <h3 className="text-sm font-bold text-[var(--color-panel)]">
                    {copy.sections[section]}
                  </h3>
                  <ul className="divide-y divide-[var(--color-border)] rounded-md border border-[var(--color-border)]">
                    {sectionChecks.map((check) => renderCompactCheckRow(check, false))}
                  </ul>
                </section>
              );
            })}
          </div>
        </details>
      ) : null}

      <section aria-labelledby="setup-settings-heading">
        <details className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
          <summary className="flex min-h-12 cursor-pointer items-center gap-2 rounded-lg p-4 text-lg font-semibold text-[var(--color-panel)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]">
            <span id="setup-settings-heading">
              {copy.settings.summaryLabel(destinations.length)}
            </span>
          </summary>
          <div className="space-y-3 border-t border-[var(--color-border)] p-4">
            <p className="text-sm text-[var(--color-text-muted)]">{copy.settings.description}</p>
            {destinations.length === 0 ? (
              <p className="text-sm text-[var(--color-text-muted)]">{copy.settings.empty}</p>
            ) : (
              <>
                <div className="space-y-1">
                  <label htmlFor={settingsSearchId} className="text-sm font-medium">
                    {copy.settings.searchLabel}
                  </label>
                  <input
                    id={settingsSearchId}
                    type="search"
                    value={settingsQuery}
                    onChange={(event) => setSettingsQuery(event.target.value)}
                    placeholder={copy.settings.searchPlaceholder}
                    autoComplete="off"
                    className="min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-sm focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-highlight)]"
                  />
                </div>
                {normalizedSettingsQuery ? (
                  <p role="status" className="text-xs text-[var(--color-text-muted)]">
                    {copy.settings.searchSummary(visibleDestinationRows.length)}
                  </p>
                ) : null}
                {visibleDestinationRows.length === 0 ? (
                  <p className="text-sm text-[var(--color-text-muted)]">
                    {copy.settings.searchEmpty}
                  </p>
                ) : (
                  <nav aria-label={copy.settings.roleScope} className="space-y-4">
                    {SETTINGS_GROUP_ORDER.map((group) => {
                      const groupDestinations = visibleDestinationRows.filter(
                        (row) => row.destination.group === group,
                      );
                      if (groupDestinations.length === 0) return null;
                      return (
                        <div key={group} className="space-y-2">
                          <h3 className="text-sm font-bold text-[var(--color-panel)]">
                            {copy.settings.groups[group]}
                          </h3>
                          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                            {groupDestinations.map((row) => (
                              <li key={row.destination.id}>
                                <a
                                  href={row.destination.to}
                                  className="flex h-full flex-col gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] p-3 transition-colors hover:border-[var(--color-primary)] hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                                >
                                  <span className="text-sm font-semibold text-[var(--color-panel)]">
                                    {row.label}
                                  </span>
                                  <span className="text-xs text-[var(--color-text-muted)]">
                                    {row.description}
                                  </span>
                                </a>
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                  </nav>
                )}
              </>
            )}
          </div>
        </details>
      </section>
    </div>
  );
}

export function SetupHealthPage() {
  const copy = useAdminCopy(setupHealthCopy);
  const identity = useQuery(adminIdentityQueryOptions());
  const admin = identity.data?.admin;
  const enabled = admin?.status === "active";
  const query = useQuery(setupHealthQueryOptions(admin));

  let content: ReactNode;
  if (identity.isPending) {
    content = <p role="status">{copy.page.checkingIdentity}</p>;
  } else if (!enabled || !admin) {
    content = <p role="alert">{copy.page.identityUnconfirmed}</p>;
  } else if (query.isLoading) {
    content = <p role="status">{copy.page.loading}</p>;
  } else if (query.isError) {
    content = (
      <LoadFailure
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  } else {
    content = (
      <SetupHealthContent
        checks={query.data?.checks ?? []}
        role={admin.role}
        checkedAt={query.data?.checkedAt ?? null}
        onRecheck={() => query.refetch().then(() => undefined)}
        rechecking={query.isFetching}
      />
    );
  }

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold">{copy.page.title}</h1>
        <p className="text-[var(--color-text-muted)]">{copy.page.description}</p>
        <p className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-text-muted)]">
          {copy.page.readOnlyNotice}
        </p>
      </header>
      {admin ? <StartHereRecoveryCard admin={admin} /> : null}
      {content}
      <SetupHistorySection admin={admin} />
    </div>
  );
}
