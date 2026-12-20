import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import type { AdminRole } from "../../../lib/admin/access";
import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import {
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

export function SetupHealthContent({
  checks,
  role,
  checkedAt,
}: {
  checks: SetupHealthCheck[];
  role: AdminRole;
  checkedAt: string | null;
}) {
  const { copy: commonCopy, language } = useAdminLanguage();
  const copy = useAdminCopy(setupHealthCopy);
  const volunteerCopy = useAdminCopy(volunteerWorkspaceCopy);
  const destinations = settingsDestinationsForRole(role);
  const counts: Record<SetupHealthState, number> = {
    ok: 0,
    attention: 0,
    unavailable: 0,
    info: 0,
  };
  for (const check of checks) counts[check.state]++;

  function destinationLabel(destination: (typeof destinations)[number]) {
    return destination.label.source === "nav"
      ? commonCopy.navItems[destination.label.id]
      : volunteerCopy.pages[destination.label.id].label;
  }

  return (
    <div className="space-y-5">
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
        <dl className="mt-3 grid gap-2 sm:grid-cols-4">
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

      {SETUP_HEALTH_SECTION_ORDER.map((section) => {
        const sectionChecks = checks.filter((check) => check.section === section);
        if (sectionChecks.length === 0) return null;
        const headingId = `setup-health-${section}`;
        return (
          <section key={section} aria-labelledby={headingId} className="space-y-2">
            <h2 id={headingId} className="text-lg font-semibold text-[var(--color-panel)]">
              {copy.sections[section]}
            </h2>
            <ul className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
              {sectionChecks.map((check) => {
                const text = checkCopy(check.id, language, copy);
                const value = checkValue(check, language, copy);
                return (
                  <li key={check.id} className="p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-base font-semibold text-[var(--color-panel)]">
                          {text.label}
                        </h3>
                        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
                          {text.guidance}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {value ? (
                          <span className="text-sm font-bold tabular-nums text-[var(--color-panel)]">
                            {value}
                          </span>
                        ) : null}
                        <StatusPill tone={STATE_TONE[check.state]}>
                          {copy.states[check.state]}
                        </StatusPill>
                      </div>
                    </div>
                    <a
                      href={check.href}
                      aria-label={copy.actions.openLabel(text.label)}
                      className={cn(
                        "mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-[var(--color-primary)] underline underline-offset-4",
                        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
                      )}
                    >
                      {copy.actions.open}
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      <section
        aria-labelledby="setup-settings-heading"
        className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
      >
        <header className="space-y-1">
          <h2
            id="setup-settings-heading"
            className="text-lg font-semibold text-[var(--color-panel)]"
          >
            {copy.settings.heading}
          </h2>
          <p className="text-sm text-[var(--color-text-muted)]">{copy.settings.description}</p>
        </header>
        {destinations.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">{copy.settings.empty}</p>
        ) : (
          <nav aria-label={copy.settings.roleScope} className="space-y-4">
            {SETTINGS_GROUP_ORDER.map((group) => {
              const groupDestinations = destinations.filter(
                (destination) => destination.group === group,
              );
              if (groupDestinations.length === 0) return null;
              return (
                <div key={group} className="space-y-2">
                  <h3 className="text-sm font-bold text-[var(--color-panel)]">
                    {copy.settings.groups[group]}
                  </h3>
                  <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {groupDestinations.map((destination) => (
                      <li key={destination.id}>
                        <a
                          href={destination.to}
                          className="flex h-full flex-col gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] p-3 transition-colors hover:border-[var(--color-primary)] hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                        >
                          <span className="text-sm font-semibold text-[var(--color-panel)]">
                            {destinationLabel(destination)}
                          </span>
                          <span className="text-xs text-[var(--color-text-muted)]">
                            {copy.settings.descriptions[destination.id]}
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
