import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";

import type { AdminIdentity } from "../../../lib/admin/access";
import { setupHistoryQueryOptions } from "../../../lib/admin/setupHistoryQuery";
import type { SetupHistoryItem, SetupHistoryTarget } from "../../../lib/admin/setupHistory";
import {
  filteredSetupHistoryItems,
  SETUP_HISTORY_SOURCES,
  SETUP_HISTORY_SOURCE_HREF,
  type SetupHistoryFilter,
} from "../../../lib/admin/setupHistory";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy } from "../i18n/copy";
import { formatAdminDateTime } from "../i18n/format";
import { LoadFailure } from "../LoadFailure";
import { setupHealthCopy, type SetupHealthCopy } from "./setupHealthCopy";

type SetupHistoryAdmin = Pick<AdminIdentity, "authUserId" | "role" | "status"> | null | undefined;

function targetLabel(
  target: SetupHistoryTarget,
  language: "zh" | "en",
  copy: SetupHealthCopy["history"],
) {
  if (target.kind === "payment_method") {
    const methodLabel = target.method ? copy.paymentMethods[target.method] : null;
    return copy.target.paymentMethod(methodLabel, target.reference);
  }
  if (target.kind === "adoption_status") {
    const statusLabel = language === "zh" ? target.labelZh : target.labelEn;
    return copy.target.adoptionStatus(statusLabel, target.reference);
  }
  if (target.kind === "access_account") {
    const roleLabel = target.role ? copy.roles[target.role] : null;
    return copy.target.accessAccount(roleLabel, target.reference);
  }
  return copy.target.volunteerPolicy(target.reference);
}

function HistoryRow({ item }: { item: SetupHistoryItem }) {
  const { language } = useAdminLanguage();
  const copy = useAdminCopy(setupHealthCopy).history;
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
      <div className="min-w-0">
        <p className="text-[var(--color-panel)]">
          <span className="font-semibold">{copy.actions[item.action]}</span>
          {" · "}
          <span>{targetLabel(item.target, language, copy)}</span>
        </p>
        <p className="mt-1 text-xs text-[var(--color-text-muted)]">
          {copy.sources[item.source]}
          {" · "}
          {copy.actor(item.actorEmail)}
          {" · "}
          {formatAdminDateTime(item.timestamp, language)}
        </p>
      </div>
      <a
        href={SETUP_HISTORY_SOURCE_HREF[item.source]}
        className="inline-flex min-h-11 shrink-0 items-center text-xs font-semibold text-[var(--color-primary)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
      >
        {copy.open}
      </a>
    </li>
  );
}

export function SetupHistorySection({ admin }: { admin?: SetupHistoryAdmin }) {
  const copy = useAdminCopy(setupHealthCopy).history;
  const filterId = useId();
  const [sourceFilter, setSourceFilter] = useState<SetupHistoryFilter>("all");
  const query = useQuery({
    ...setupHistoryQueryOptions(admin),
    enabled: admin?.status === "active" && admin?.role === "admin",
  });

  if (!admin || admin.role !== "admin") return null;

  return (
    <section
      aria-labelledby="setup-history-heading"
      className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
    >
      <h2 id="setup-history-heading" className="text-lg font-semibold text-[var(--color-panel)]">
        {copy.heading}
      </h2>
      <p className="mt-1 text-sm text-[var(--color-text-muted)]">{copy.description}</p>
      {query.isLoading ? (
        <p role="status" className="mt-3 text-sm text-[var(--color-text-muted)]">
          {copy.loading}
        </p>
      ) : query.isError ? (
        <div className="mt-3">
          <LoadFailure
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        </div>
      ) : !query.data ? null : query.data.items.length === 0 ? (
        <p role="status" className="mt-3 text-sm text-[var(--color-text-muted)]">
          {copy.empty}
        </p>
      ) : (
        <>
          {!query.data.complete ? (
            <p
              role="alert"
              className="mt-3 rounded-md border border-[var(--color-warning)] bg-[var(--color-warning-highlight)] px-3 py-2 text-sm text-[var(--color-warning)]"
            >
              {copy.incomplete}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label
              htmlFor={filterId}
              className="text-xs font-medium text-[var(--color-text-muted)]"
            >
              {copy.filterLabel}
            </label>
            <select
              id={filterId}
              value={sourceFilter}
              onChange={(event) => setSourceFilter(event.target.value as SetupHistoryFilter)}
              className="min-h-11 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-sm focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-highlight)]"
            >
              <option value="all">{copy.allSources}</option>
              {SETUP_HISTORY_SOURCES.map((source) => (
                <option key={source} value={source}>
                  {copy.sources[source]}
                </option>
              ))}
            </select>
          </div>
          {(() => {
            const items = filteredSetupHistoryItems(query.data.items, sourceFilter);
            if (items.length === 0) {
              return (
                <p role="status" className="mt-3 text-sm text-[var(--color-text-muted)]">
                  {copy.filterEmpty}
                </p>
              );
            }
            const latest = items.slice(0, 3);
            const rest = items.slice(3);
            return (
              <>
                <ol className="mt-2 divide-y divide-[var(--color-border)]">
                  {latest.map((item) => (
                    <HistoryRow key={item.id} item={item} />
                  ))}
                </ol>
                {rest.length > 0 ? (
                  <details key={sourceFilter} className="border-t border-[var(--color-border)]">
                    <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]">
                      {copy.showAll(items.length)}
                    </summary>
                    <ol className="divide-y divide-[var(--color-border)]">
                      {rest.map((item) => (
                        <HistoryRow key={item.id} item={item} />
                      ))}
                    </ol>
                  </details>
                ) : null}
              </>
            );
          })()}
        </>
      )}
    </section>
  );
}
