import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { fetchAdminJson } from "../../lib/admin/http";
import { animalListCopy } from "./animalListCopy";
import { backlogCopy } from "./content/backlogCopy";
import { FOCUS_CURRENT_ITEM_ID, FocusCompletion } from "./FocusCompletion";
import { FocusShell, FocusStateMessage } from "./FocusShell";
import { useAdminCopy } from "./i18n/copy";
import { LoadFailure } from "./LoadFailure";

type RepairItem = {
  kind: "animal" | "content";
  itemId: string;
  entityId: string;
  status: "pending" | "claimed" | "failed";
  attempts: number;
  nextRetryAt: string | null;
  lastErrorCode: string | null;
  createdAt: string;
};
type Backlog = {
  pending: number;
  claimed: number;
  failed: number;
  oldestAgeSeconds: number;
  items: RepairItem[];
};

type MediaRepairFocus = {
  skipped: readonly string[];
  onSkip: (key: string) => void;
  onRestart: () => void;
  onRetried?: (item: RepairItem) => void;
  completion?: { message: string; completedKey: string; viewHref?: string } | null;
  backHref?: string;
};

export function MediaRepairQueue({ focus }: { focus?: MediaRepairFocus } = {}) {
  const copy = useAdminCopy(animalListCopy).mediaRepair;
  const focusCopy = useAdminCopy(backlogCopy).media;
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [corrected, setCorrected] = useState(false);
  const queue = useQuery({
    queryKey: ["admin-media-repairs"],
    queryFn: () => fetchAdminJson<Backlog>("/api/admin/media-repairs"),
  });
  const retry = useMutation({
    mutationFn: (item: RepairItem) =>
      fetchAdminJson<{ retried: true }>("/api/admin/media-repairs", {
        method: "POST",
        body: JSON.stringify({
          kind: item.kind,
          itemId: item.itemId,
          reason: reason.trim(),
          causeCorrected: corrected,
        }),
      }),
    onSuccess: (_result, item) => {
      setSelected(null);
      setReason("");
      setCorrected(false);
      void queryClient.invalidateQueries({ queryKey: ["admin-media-repairs"] });
      focus?.onRetried?.(item);
    },
  });
  const backlog = queue.data;
  const failedItems = focus
    ? (backlog?.items ?? []).filter((item) => item.status === "failed")
    : [];
  const nextFocusItem =
    failedItems.find((item) => !focus?.skipped.includes(`${item.kind}:${item.itemId}`)) ?? null;
  const nextFocusKey = nextFocusItem ? `${nextFocusItem.kind}:${nextFocusItem.itemId}` : null;
  useEffect(() => {
    if (!focus) return;
    setSelected(null);
    setReason("");
    setCorrected(false);
  }, [focus, nextFocusKey]);

  function renderItem(item: RepairItem) {
    const key = item.kind + ":" + item.itemId;
    return (
      <>
        <div className="break-all font-medium">
          {copy.kind[item.kind]} · {copy.status[item.status]}
        </div>
        <div className="break-all text-[var(--color-text-muted)]">
          {copy.record(item.entityId)}
          {item.attempts > 0 && <> · {copy.attempts(item.attempts)}</>}
          {item.lastErrorCode && <> · {copy.errorCode(item.lastErrorCode)}</>}
        </div>
        <div className="text-[var(--color-text-muted)]">
          {copy.created(item.createdAt)}
          {item.nextRetryAt ? <> · {copy.nextRetry(item.nextRetryAt)}</> : null}
        </div>
        {item.status === "failed" ? (
          <button
            type="button"
            disabled={retry.isPending}
            onClick={() => {
              retry.reset();
              setSelected(key);
              setReason("");
              setCorrected(false);
            }}
            className="mt-2 min-h-11 rounded border border-[var(--color-border)] px-3"
          >
            {copy.review}
          </button>
        ) : null}
        {selected === key && item.status === "failed" ? (
          <form
            className="mt-3 space-y-2"
            onSubmit={async (event) => {
              event.preventDefault();
              try {
                await retry.mutateAsync(item);
              } catch {
                // The visible error below remains available for correction.
              }
            }}
          >
            <label className="block">
              {copy.reasonLabel}
              <textarea
                disabled={retry.isPending}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                minLength={10}
                maxLength={500}
                required
                className="mt-1 block w-full rounded border p-2"
              />
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                disabled={retry.isPending}
                checked={corrected}
                onChange={(event) => setCorrected(event.target.checked)}
                required
              />
              {copy.confirmFixed}
            </label>
            {retry.isError ? <p role="alert">{copy.retryFailed}</p> : null}
            <button
              type="submit"
              disabled={!corrected || reason.trim().length < 10 || retry.isPending}
              className="min-h-11 rounded bg-[var(--color-primary)] px-3 text-white disabled:opacity-50"
            >
              {retry.isPending ? copy.submitting : copy.submit}
            </button>
          </form>
        ) : null}
      </>
    );
  }

  if (focus) {
    const skippedOnPage =
      failedItems.length > 0 &&
      failedItems.every((item) => focus.skipped.includes(`${item.kind}:${item.itemId}`));
    const remainingCount = failedItems.filter(
      (item) => !focus.skipped.includes(`${item.kind}:${item.itemId}`),
    ).length;
    const nextFocusId = nextFocusItem ? `${nextFocusItem.kind}:${nextFocusItem.itemId}` : null;
    const hasNextItem = Boolean(
      focus.completion && nextFocusId && nextFocusId !== focus.completion.completedKey,
    );
    return (
      <FocusShell
        backLabel={focusCopy.dashboard}
        title={focusCopy.title}
        intro={focusCopy.intro}
        remainingLabel={
          nextFocusItem ? focusCopy.remaining(Math.max(1, remainingCount)) : undefined
        }
        skippedCount={focus.skipped.length}
        restartLabel={focusCopy.restart}
        onRestart={focus.onRestart}
        footerHref="/admin?section=cat#media-repairs"
        footerLabel={focusCopy.openAll}
      >
        {queue.isLoading ? <p role="status">{focusCopy.loading}</p> : null}
        {queue.isError ? (
          <LoadFailure
            error={queue.error}
            onRetry={() => void queue.refetch()}
            title={copy.loadFailed}
            retryLabel={copy.retryLoad}
          />
        ) : null}
        {backlog && !queue.isError ? (
          <>
            {focus.completion && (
              <FocusCompletion
                message={focus.completion.message}
                focusKey={focus.completion.completedKey}
                nextTargetId={FOCUS_CURRENT_ITEM_ID}
                onNext={hasNextItem ? () => undefined : undefined}
                backHref={focus.backHref}
                viewHref={focus.completion.viewHref}
              />
            )}
            {nextFocusItem ? (
              <article
                id={hasNextItem ? FOCUS_CURRENT_ITEM_ID : undefined}
                tabIndex={hasNextItem ? -1 : undefined}
                className="space-y-3 rounded-lg border border-[var(--color-border)] p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              >
                {renderItem(nextFocusItem)}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => focus.onSkip(nextFocusKey!)}
                    className="min-h-11 rounded border border-[var(--color-border)] px-3"
                  >
                    {focusCopy.skip}
                  </button>
                </div>
              </article>
            ) : (
              <FocusStateMessage kind={skippedOnPage ? "skipped" : "empty"}>
                {skippedOnPage ? focusCopy.pageSkipped : focusCopy.empty}
              </FocusStateMessage>
            )}
          </>
        ) : null}
      </FocusShell>
    );
  }

  return (
    <section className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
      <h2 className="text-lg font-bold text-[var(--color-panel)]">{copy.heading}</h2>
      {queue.isLoading ? <p role="status">{copy.loading}</p> : null}
      {queue.isError ? (
        <LoadFailure
          error={queue.error}
          onRetry={() => void queue.refetch()}
          title={copy.loadFailed}
          retryLabel={copy.retryLoad}
        />
      ) : null}
      {backlog && !queue.isError ? (
        <>
          <p role="status" className="text-sm">
            {copy.summary(backlog.pending, backlog.claimed, backlog.failed)}
            {backlog.oldestAgeSeconds > 0 &&
              backlog.pending + backlog.claimed + backlog.failed > 0 && (
                <> · {copy.oldest(backlog.oldestAgeSeconds)}</>
              )}
          </p>
          {backlog.items.length > 0 && (
            <details open={backlog.failed > 0}>
              <summary className="w-fit cursor-pointer py-2 text-sm font-medium">
                {copy.details}
              </summary>
              <ul className="space-y-2">
                {backlog.items.map((item) => {
                  const key = item.kind + ":" + item.itemId;
                  return (
                    <li
                      key={key}
                      className="rounded border border-[var(--color-border)] p-3 text-sm"
                    >
                      {renderItem(item)}
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </>
      ) : null}
    </section>
  );
}
