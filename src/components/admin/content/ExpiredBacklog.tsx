import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchAdminJson } from "../../../lib/admin/http";
import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import {
  clearBacklogSkips,
  readBacklogSkipped,
  rememberBacklogProgress,
} from "../../../lib/operations/backlogProgress";
import type { ContentDetail } from "../../../lib/content/types";
import {
  expiredVisibility,
  oldestExpiredItem,
  soonestScheduledItem,
} from "../../../lib/content/expiredBacklog";
import type { ReviewQueueRow } from "../../../lib/contentReview/service";
import { Button } from "../../ui/button";
import { useAdminLanguage } from "../adminI18n";
import { ConfirmActionDialog } from "../ConfirmActionDialog";
import { FocusShell, FocusStateMessage } from "../FocusShell";
import { useAdminCopy } from "../i18n/copy";
import { formatAdminDateTime } from "../i18n/format";
import { LoadFailure } from "../LoadFailure";
import { ContentScheduleForm } from "./ContentScheduleForm";
import { parseDatetimeLocalToIso } from "./contentAdminLogic";
import { backlogCopy } from "./backlogCopy";

type ContentResponse = { content: ContentDetail };

export function ExpiredBacklog({
  quality = "expired",
}: {
  quality?: "expired" | "scheduled";
} = {}) {
  const allCopy = useAdminCopy(backlogCopy);
  const expiredCopy = allCopy.content;
  const scheduledCopy = allCopy.contentScheduled;
  const copy = quality === "scheduled" ? scheduledCopy : expiredCopy;
  const progressKey = quality === "scheduled" ? "content-scheduled" : "content-expired";
  const { language } = useAdminLanguage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const identity = useQuery(adminIdentityQueryOptions());
  const actorId = identity.data?.admin.authUserId ?? "";
  const [mode, setMode] = useState<"review" | "schedule" | "archive">("review");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [skipped, setSkipped] = useState<string[]>([]);
  useEffect(() => {
    if (!actorId) {
      setSkipped([]);
      return;
    }
    const stored = readBacklogSkipped(progressKey, actorId);
    setSkipped(stored);
    rememberBacklogProgress(progressKey, { actorId, skipped: stored });
  }, [actorId, progressKey]);
  const queue = useQuery({
    queryKey: ["editorial-review", "content", quality, "backlog"],
    queryFn: ({ signal }) =>
      fetchAdminJson<{ items: ReviewQueueRow[]; total: number }>(
        `/api/admin/content-review?kind=content&quality=${quality}&page=1`,
        { signal },
      ),
  });
  const availableItems = (queue.data?.items ?? []).filter(
    (row) => !skipped.includes(row.entity_id),
  );
  const item =
    quality === "scheduled"
      ? soonestScheduledItem(availableItems)
      : oldestExpiredItem(availableItems);
  const detail = useQuery({
    queryKey: ["admin-content-detail", item?.entity_id, "backlog"],
    enabled: item != null,
    queryFn: ({ signal }) =>
      fetchAdminJson<ContentResponse>(`/api/admin/content/${item!.entity_id}`, { signal }),
  });

  useEffect(() => {
    setMode("review");
    setMessage("");
  }, [item?.entity_id]);

  async function complete(action: "archive" | "schedule", body: unknown) {
    if (!item || pending) return;
    setPending(true);
    setMessage("");
    try {
      const path =
        action === "archive"
          ? `/api/admin/content/${item.entity_id}/archive`
          : `/api/admin/content/${item.entity_id}/publication-metadata`;
      await fetchAdminJson(path, {
        method: action === "archive" ? "POST" : "PUT",
        body: JSON.stringify(body),
      });
      await queryClient.invalidateQueries({ queryKey: ["editorial-review", "content", quality] });
      rememberBacklogProgress(progressKey, { actorId, skipped });
      setMode("review");
      setMessage(copy.saved);
    } catch {
      setMessage(copy.failed);
    } finally {
      setPending(false);
    }
  }

  const content = detail.data?.content;
  const visibility = item ? expiredVisibility(item) : null;
  const remaining = Math.max(item ? 1 : 0, (queue.data?.total ?? 0) - skipped.length);
  const skipCurrent = () => {
    if (!item) return;
    const next = [...skipped, item.entity_id].slice(-100);
    setSkipped(next);
    rememberBacklogProgress(progressKey, { actorId, skipped: next });
    setMessage("");
  };
  const restart = () => {
    setSkipped([]);
    clearBacklogSkips(progressKey, { actorId });
  };

  return (
    <FocusShell
      backLabel={copy.dashboard}
      title={copy.title}
      intro={copy.intro}
      remainingLabel={item ? copy.remaining(remaining) : undefined}
      skippedCount={skipped.length}
      restartLabel={copy.restart}
      onRestart={restart}
    >
      {queue.isPending && <p role="status">{copy.loading}</p>}
      {queue.error && <LoadFailure error={queue.error} onRetry={() => void queue.refetch()} />}
      {queue.data && !item && (
        <FocusStateMessage
          kind={skipped.length > 0 && (queue.data.total ?? 0) > 0 ? "skipped" : "empty"}
        >
          {skipped.length > 0 && (queue.data.total ?? 0) > 0 ? copy.pageSkipped : copy.empty}
        </FocusStateMessage>
      )}
      {message && <p role="status">{message}</p>}
      {item && (
        <article className="space-y-4 rounded-lg border border-[var(--color-border)] p-4">
          <h2 className="text-xl font-semibold">{item.title}</h2>
          <p className="font-medium">{visibility ? copy.visibility[visibility] : ""}</p>
          {quality === "scheduled"
            ? item.effective_from && (
                <p>{scheduledCopy.starts(formatAdminDateTime(item.effective_from, language))}</p>
              )
            : item.effective_until && (
                <p>{expiredCopy.expired(formatAdminDateTime(item.effective_until, language))}</p>
              )}
          {detail.error && (
            <LoadFailure error={detail.error} onRetry={() => void detail.refetch()} />
          )}
          {content && <p>{content.summary || content.body}</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => {
                rememberBacklogProgress(progressKey, { actorId });
                void navigate({
                  to: "/admin/content/$id",
                  params: { id: item.entity_id },
                  search: { quality, backlog: "content" },
                  hash: "content-panel-basic",
                });
              }}
            >
              {copy.update}
            </Button>
            <Button type="button" variant="outline" onClick={() => setMode("schedule")}>
              {copy.reschedule}
            </Button>
            <Button type="button" variant="outline" onClick={() => setMode("archive")}>
              {copy.archive}
            </Button>
            <Button type="button" variant="outline" onClick={skipCurrent}>
              {copy.skip}
            </Button>
          </div>
          {mode === "schedule" && content && (
            <ContentScheduleForm
              content={content}
              onCancel={() => setMode("review")}
              onSave={async (dates) =>
                complete("schedule", {
                  expectedVersion: content.version,
                  contentClass: content.contentClass ?? "unreviewed",
                  sourceReference: content.sourceReference ?? null,
                  contentOwner: content.contentOwner ?? null,
                  effectiveFrom: dates.effectiveFrom
                    ? parseDatetimeLocalToIso(dates.effectiveFrom)
                    : null,
                  effectiveUntil: dates.effectiveUntil
                    ? parseDatetimeLocalToIso(dates.effectiveUntil)
                    : null,
                })
              }
            />
          )}
        </article>
      )}
      <ConfirmActionDialog
        open={mode === "archive" && content != null}
        onOpenChange={(open) => {
          if (!open) setMode("review");
        }}
        title={copy.archive}
        consequence={copy.archiveConfirm}
        confirmLabel={copy.archive}
        destructive
        reason="none"
        onConfirm={() => complete("archive", { expectedVersion: content?.version })}
      />
    </FocusShell>
  );
}
