import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { CATCH_UP_GROUP_HREFS, type CatchUpResponse } from "../../../lib/admin/catchUp";
import { catchUpQueryOptions } from "../../../lib/admin/catchUpQuery";
import { fetchAdminJson } from "../../../lib/admin/http";
import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import { Button } from "../../ui/button";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy } from "../i18n/copy";
import { formatAdminDateTime } from "../i18n/format";
import { catchUpCopy } from "./catchUpCopy";

const CARD_CLASS = "rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4";

export function AdminCatchUpCardView({
  response,
  isFetching,
  marking,
  markError,
  onMark,
  onRetry,
}: {
  response: CatchUpResponse;
  isFetching: boolean;
  marking: boolean;
  markError: boolean;
  onMark: () => void;
  onRetry: () => void;
}) {
  const { language } = useAdminLanguage();
  const copy = useAdminCopy(catchUpCopy);
  const visibleGroups = response.groups.filter(
    (group) => group.state === "unavailable" || group.count > 0,
  );
  const caughtUp = response.status === "ready" && response.complete && visibleGroups.length === 0;

  return (
    <section aria-labelledby="admin-catch-up-heading" className={CARD_CLASS}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="admin-catch-up-heading"
            className="text-lg font-semibold text-[var(--color-panel)]"
          >
            {copy.title}
          </h2>
          {response.status === "ready" && response.lastCaughtUpAt ? (
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              {copy.lastCaughtUp(formatAdminDateTime(response.lastCaughtUpAt, language))}
            </p>
          ) : null}
        </div>
        {response.status === "first_visit" ? (
          <Button type="button" onClick={onMark} disabled={marking}>
            {marking ? copy.marking : copy.mark}
          </Button>
        ) : null}
      </div>

      {response.status === "first_visit" ? (
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">{copy.firstVisit}</p>
      ) : (
        <>
          {visibleGroups.length > 0 ? (
            <ul className="mt-3 divide-y divide-[var(--color-border)]">
              {visibleGroups.map((group) => {
                const groupCopy = copy.groups[group.id];
                const summary =
                  group.state === "ready" ? groupCopy.summary(group.count) : copy.groupUnavailable;
                return (
                  <li
                    key={group.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                  >
                    <p className="min-w-0">
                      <span className="font-semibold text-[var(--color-panel)]">
                        {groupCopy.label}
                      </span>
                      {" · "}
                      <span className="text-[var(--color-text-muted)]">{summary}</span>
                    </p>
                    <a
                      href={CATCH_UP_GROUP_HREFS[group.id]}
                      aria-label={copy.openLabel(groupCopy.label)}
                      className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-[var(--color-primary)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                    >
                      {copy.open}
                    </a>
                  </li>
                );
              })}
            </ul>
          ) : null}

          {caughtUp ? (
            <p role="status" className="mt-2 text-sm text-[var(--color-text-muted)]">
              {copy.caughtUp}
            </p>
          ) : null}

          {!response.complete ? (
            <div
              role="alert"
              className="mt-3 space-y-2 rounded-md border border-[var(--color-warning)] bg-[var(--color-warning-highlight)] p-3 text-sm"
            >
              <p>{copy.incomplete}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={onRetry} disabled={isFetching}>
                  {copy.retry}
                </Button>
                <Button type="button" onClick={onMark} disabled>
                  {copy.mark}
                </Button>
              </div>
            </div>
          ) : visibleGroups.length > 0 ? (
            <div className="mt-3">
              <Button type="button" onClick={onMark} disabled={marking}>
                {marking ? copy.marking : copy.mark}
              </Button>
            </div>
          ) : null}
        </>
      )}

      {markError ? (
        <p role="alert" className="mt-2 text-sm text-[var(--color-error)]">
          {copy.markFailed}
        </p>
      ) : null}
    </section>
  );
}

export function AdminCatchUpCard() {
  const copy = useAdminCopy(catchUpCopy);
  const identity = useQuery(adminIdentityQueryOptions());
  const admin = identity.data?.admin;
  const query = useQuery(catchUpQueryOptions(admin));
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () =>
      fetchAdminJson<{ lastCaughtUpAt: string }>("/api/admin/catch-up", {
        method: "POST",
        body: JSON.stringify({ action: "mark_caught_up" }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["admin-catch-up"] });
    },
  });

  if (!admin || admin.status !== "active") return null;
  if (query.isLoading) {
    return (
      <section aria-labelledby="admin-catch-up-heading" className={CARD_CLASS}>
        <h2 id="admin-catch-up-heading" className="text-lg font-semibold text-[var(--color-panel)]">
          {copy.title}
        </h2>
        <p role="status" className="mt-2 text-sm text-[var(--color-text-muted)]">
          {copy.loading}
        </p>
      </section>
    );
  }
  if (query.isError) {
    return (
      <section aria-labelledby="admin-catch-up-heading" className={CARD_CLASS}>
        <h2 id="admin-catch-up-heading" className="text-lg font-semibold text-[var(--color-panel)]">
          {copy.title}
        </h2>
        <div role="alert" className="mt-2 flex flex-wrap items-center gap-3 text-sm">
          <p>{copy.unavailable}</p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            {copy.retry}
          </Button>
        </div>
      </section>
    );
  }
  if (!query.data) return null;
  return (
    <AdminCatchUpCardView
      response={query.data}
      isFetching={query.isFetching}
      marking={mutation.isPending}
      markError={mutation.isError}
      onMark={() => mutation.mutate()}
      onRetry={() => void query.refetch()}
    />
  );
}
