import { useRef, useState } from "react";
import { fetchAdminJson } from "../../../lib/admin/http";
import { Clock, Eye, EyeOff } from "lucide-react";

import type { StoryUpdate } from "../../../lib/content/types";
import { useAdminCopy } from "../i18n/copy";
import { StatusPill } from "../StatusBadge";
import { contentCommonCopy } from "./contentCommonCopy";
import { StoryUpdateEditor, type StoryUpdateEditValues } from "./ContentChildEditor";
import { editorPanelsCopy } from "./editorPanelsCopy";

type ContentTimelineProps = {
  updates: StoryUpdate[];
  onGenerateDrafts?: (updateId: string) => void;
  generatingUpdateId?: string | null;
  disabled?: boolean;
  /** The content item the updates belong to; required for the in-place editor. */
  contentId?: string;
  /**
   * Correct one existing update in place (UX round 2, #8). When absent the timeline stays exactly
   * as it was: a read-only list that can only create adopter drafts.
   */
  onEditUpdate?: (updateId: string, values: StoryUpdateEditValues) => Promise<void>;
};

export function ContentTimeline({
  updates,
  onGenerateDrafts,
  generatingUpdateId,
  disabled = false,
  contentId,
  onEditUpdate,
}: ContentTimelineProps) {
  const copy = useAdminCopy(editorPanelsCopy).timeline;
  const common = useAdminCopy(contentCommonCopy);
  // One body surface for the whole timeline: the detail query never carries an update body, so a
  // body is fetched at most once, shared by the read-only view and the editor, and replaced by the
  // text the staff member just saved. A token per update makes a slow GET that started before a
  // successful save stale, so it can never reassert the old text.
  const [bodies, setBodies] = useState<Record<string, string>>({});
  const [bodiesLoading, setBodiesLoading] = useState<Record<string, boolean>>({});
  const [bodiesFailed, setBodiesFailed] = useState<Record<string, boolean>>({});
  const bodyTokens = useRef<Record<string, number>>({});

  const bumpBodyToken = (updateId: string) => {
    const token = (bodyTokens.current[updateId] ?? 0) + 1;
    bodyTokens.current[updateId] = token;
    return token;
  };

  const bodyFor = (update: StoryUpdate): string | null => {
    if (update.id in bodies) return bodies[update.id] ?? "";
    if (update.bodyLoaded !== false) return update.body ?? "";
    return null;
  };

  const loadBody = async (update: StoryUpdate) => {
    if (update.bodyLoaded !== false || update.id in bodies || bodiesLoading[update.id]) return;
    const token = bumpBodyToken(update.id);
    setBodiesLoading((current) => ({ ...current, [update.id]: true }));
    setBodiesFailed((current) => ({ ...current, [update.id]: false }));
    try {
      const data = await fetchAdminJson<{ body: string | null }>(
        `/api/admin/content/${update.contentItemId}?updateId=${update.id}`,
      );
      if (bodyTokens.current[update.id] !== token) return;
      setBodies((current) => ({ ...current, [update.id]: data.body ?? "" }));
    } catch {
      if (bodyTokens.current[update.id] === token)
        setBodiesFailed((current) => ({ ...current, [update.id]: true }));
    } finally {
      if (bodyTokens.current[update.id] === token)
        setBodiesLoading((current) => ({ ...current, [update.id]: false }));
    }
  };

  const saveEdit = async (update: StoryUpdate, values: StoryUpdateEditValues) => {
    if (!onEditUpdate) return;
    await onEditUpdate(update.id, values);
    const savedBody = values.body;
    if (savedBody === undefined) return;
    // The saved text wins over a body read that began before the correction.
    bumpBodyToken(update.id);
    setBodiesLoading((current) => ({ ...current, [update.id]: false }));
    setBodiesFailed((current) => ({ ...current, [update.id]: false }));
    setBodies((current) => ({ ...current, [update.id]: savedBody }));
  };

  if (updates.length === 0) {
    return (
      <p className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-sm text-[var(--color-text-muted)]">
        {copy.empty}
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {updates.map((update) => (
        <article
          key={update.id}
          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill tone={update.visibility === "public" ? "success" : "neutral"}>
                  {update.visibility === "public" ? (
                    <Eye className="h-3 w-3" />
                  ) : (
                    <EyeOff className="h-3 w-3" />
                  )}
                  {common.visibility[update.visibility]}
                </StatusPill>
                <span className="rounded-full bg-[var(--color-surface-2)] px-2 py-1 text-xs font-semibold text-[var(--color-panel)]">
                  {common.updateKinds[update.kind]}
                </span>
              </div>
              <h3 className="mt-2 text-base font-bold text-[var(--color-panel)]">{update.title}</h3>
              <UpdateBody
                update={update}
                body={bodyFor(update)}
                loading={Boolean(bodiesLoading[update.id])}
                failed={Boolean(bodiesFailed[update.id])}
                onLoad={() => void loadBody(update)}
              />
            </div>
            <div className="flex shrink-0 flex-col items-end gap-2 text-xs text-[var(--color-text-muted)]">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" />
                {common.date(update.occurredAt)}
              </span>
              {onGenerateDrafts && update.shouldGenerateAdopterDrafts ? (
                <button
                  type="button"
                  disabled={disabled || generatingUpdateId === update.id}
                  onClick={() => onGenerateDrafts(update.id)}
                  className="rounded-md border border-[var(--color-border)] px-2 py-1 font-semibold text-[var(--color-panel)] disabled:opacity-60"
                >
                  {generatingUpdateId === update.id ? copy.creating : copy.createDrafts}
                </button>
              ) : null}
            </div>
          </div>
          {contentId && onEditUpdate ? (
            <StoryUpdateEditor
              update={update}
              disabled={disabled}
              // The timeline owns the loaded body, so a save refreshes both the expanded body and
              // the editor without refetching it separately.
              body={bodyFor(update)}
              bodyLoading={Boolean(bodiesLoading[update.id])}
              bodyFailed={Boolean(bodiesFailed[update.id])}
              onLoadBody={() => void loadBody(update)}
              onSave={(values) => saveEdit(update, values)}
            />
          ) : null}
        </article>
      ))}
    </div>
  );
}

function UpdateBody({
  update,
  body,
  loading,
  failed,
  onLoad,
}: {
  update: StoryUpdate;
  body: string | null;
  loading: boolean;
  failed: boolean;
  onLoad: () => void;
}) {
  const copy = useAdminCopy(editorPanelsCopy).timeline;
  if (body !== null)
    return body ? (
      <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--color-text-muted)]">{body}</p>
    ) : (
      <p className="text-sm">{copy.noBody}</p>
    );
  return (
    <div>
      <button
        type="button"
        disabled={loading}
        onClick={onLoad}
        className="mt-2 text-sm underline"
        aria-label={`${copy.readBody}: ${update.title}`}
      >
        {loading ? copy.loading : copy.readBody}
      </button>
      {failed ? <p role="alert">{copy.bodyFailed}</p> : null}
    </div>
  );
}
