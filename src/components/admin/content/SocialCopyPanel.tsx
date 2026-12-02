import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Save, Wand2 } from "lucide-react";

import type { SocialCopyStatus, SocialCopyVariant } from "../../../lib/content/types";
import { useAdminCopy } from "../i18n/copy";
import { StatusPill } from "../StatusBadge";
import { contentCommonCopy } from "./contentCommonCopy";
import {
  copyTextToClipboard,
  parseSocialHashtags,
  socialCopyClipboardText,
  socialCopyDraftIsDirty,
} from "./contentAdminLogic";
import { editorPanelsCopy } from "./editorPanelsCopy";

export type SocialCopyPatch = {
  copyText: string;
  hashtags: string[];
};

type SocialCopyPanelProps = {
  copies: SocialCopyVariant[];
  onGenerate?: () => void;
  onUpdateStatus?: (copyId: string, status: SocialCopyStatus) => void;
  onSave?: (copyId: string, patch: SocialCopyPatch) => void;
  onDirtyChange?: (dirty: boolean) => void;
  pendingCopyId?: string | null;
  savingCopyId?: string | null;
  generating?: boolean;
  disabled?: boolean;
};

/** A failed copy to the clipboard: the browser's reason when it gave one, written when it renders. */
type ClipboardFailure = { detail?: string };

export function SocialCopyPanel({
  copies,
  onGenerate,
  onUpdateStatus,
  onSave,
  onDirtyChange,
  pendingCopyId,
  savingCopyId,
  generating = false,
  disabled = false,
}: SocialCopyPanelProps) {
  const text = useAdminCopy(editorPanelsCopy).social;
  // The editor's header and leave guard must see unsaved social text like they see every other
  // panel (audit #1). Each card reports its own draft state; the panel reports the aggregate.
  // The reporter's identity is stable so a dirty card's effect is not cleaned up on every render.
  const [dirtyCopyIds, setDirtyCopyIds] = useState<ReadonlySet<string>>(() => new Set());
  const reportCopyDirty = useCallback((copyId: string, dirty: boolean) => {
    setDirtyCopyIds((current) => {
      if (dirty === current.has(copyId)) return current;
      const next = new Set(current);
      if (dirty) next.add(copyId);
      else next.delete(copyId);
      return next;
    });
  }, []);
  useEffect(() => {
    onDirtyChange?.(dirtyCopyIds.size > 0);
  }, [dirtyCopyIds, onDirtyChange]);
  return (
    <section id="content-panel-social" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--color-panel)]">{text.heading}</h2>
          <p className="text-sm text-[var(--color-text-muted)]">{text.intro}</p>
        </div>
        {onGenerate ? (
          <button
            type="button"
            disabled={disabled || generating}
            onClick={onGenerate}
            className="inline-flex items-center gap-2 rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-bold text-[var(--color-primary-foreground)] disabled:opacity-60"
          >
            <Wand2 className="h-4 w-4" />
            {generating ? text.generating : text.generate}
          </button>
        ) : null}
      </div>

      {copies.length === 0 ? (
        <p className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-sm text-[var(--color-text-muted)]">
          {text.empty}
        </p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-3">
          {copies.map((copy) => (
            <SocialCopyCard
              key={copy.id}
              copy={copy}
              onUpdateStatus={onUpdateStatus}
              onSave={onSave}
              onDirtyChange={reportCopyDirty}
              pending={pendingCopyId === copy.id}
              saving={savingCopyId === copy.id}
              disabled={disabled}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function SocialCopyCard({
  copy,
  onUpdateStatus,
  onSave,
  onDirtyChange,
  pending,
  saving,
  disabled,
}: {
  copy: SocialCopyVariant;
  onUpdateStatus?: (copyId: string, status: SocialCopyStatus) => void;
  onSave?: (copyId: string, patch: SocialCopyPatch) => void;
  onDirtyChange: (copyId: string, dirty: boolean) => void;
  pending: boolean;
  saving: boolean;
  disabled: boolean;
}) {
  const text = useAdminCopy(editorPanelsCopy).social;
  const common = useAdminCopy(contentCommonCopy);
  const [clipboardError, setClipboardError] = useState<ClipboardFailure | null>(null);
  const savedHashtags = copy.hashtags.join(" ");
  const [draftText, setDraftText] = useState(copy.copyText);
  const [draftHashtags, setDraftHashtags] = useState(savedHashtags);
  // The last saved values this card actually showed. Dirtiness is a comparison against it, not
  // against whatever a background refetch just arrived with: an untouched field must stay clean
  // when someone else's save changes it, and an unsaved draft must survive that refetch.
  const baseline = useRef({ copyText: copy.copyText, hashtags: copy.hashtags });

  const parsedHashtags = parseSocialHashtags(draftHashtags);
  const draftMatchesServer = !socialCopyDraftIsDirty(copy, draftText, parsedHashtags);
  const dirty =
    !draftMatchesServer && socialCopyDraftIsDirty(baseline.current, draftText, parsedHashtags);
  useEffect(() => {
    if (dirty) return;
    baseline.current = { copyText: copy.copyText, hashtags: copy.hashtags };
    // This card's own save (or a clean card adopting an upstream change) follows the server.
    if (!draftMatchesServer) {
      setDraftText(copy.copyText);
      setDraftHashtags(copy.hashtags.join(" "));
    }
  }, [copy.copyText, copy.hashtags, dirty, draftMatchesServer]);

  useEffect(() => {
    onDirtyChange(copy.id, dirty);
    return () => onDirtyChange(copy.id, false);
  }, [copy.id, dirty, onDirtyChange]);
  const canSave = Boolean(onSave) && dirty && draftText.trim().length > 0 && !disabled && !saving;

  return (
    <article className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-bold text-[var(--color-panel)]">{text.platforms[copy.platform]}</h3>
        <StatusPill tone={copy.status === "copied" ? "success" : "neutral"}>
          {text.status(copy.status)}
        </StatusPill>
      </div>

      {clipboardError ? (
        <p
          role="alert"
          className="mt-3 rounded-lg border border-[var(--color-error)] bg-[var(--color-surface)] p-3 text-sm font-semibold text-[var(--color-error)]"
        >
          {common.clipboardFailed(clipboardError.detail)}
        </p>
      ) : null}

      {onSave ? (
        <div className="mt-3 space-y-3">
          <label className="block text-xs font-semibold text-[var(--color-text-muted)]">
            {text.text}
            <textarea
              rows={6}
              value={draftText}
              onChange={(event) => setDraftText(event.target.value)}
              className="mt-1 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm leading-6 text-[var(--color-text)]"
            />
          </label>
          <label className="block text-xs font-semibold text-[var(--color-text-muted)]">
            {text.hashtags}
            <input
              value={draftHashtags}
              onChange={(event) => setDraftHashtags(event.target.value)}
              className="mt-1 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm text-[var(--color-text)]"
            />
          </label>
          <button
            type="button"
            disabled={!canSave}
            onClick={() => onSave(copy.id, { copyText: draftText, hashtags: parsedHashtags })}
            className="inline-flex items-center gap-2 rounded-md bg-[var(--color-primary)] px-2 py-1 text-xs font-bold text-[var(--color-primary-foreground)] disabled:opacity-60"
          >
            <Save className="h-3 w-3" />
            {saving ? text.saving : text.save}
          </button>
          {dirty ? (
            <p role="status" className="text-xs font-semibold text-[var(--color-warning)]">
              {text.unsaved}
            </p>
          ) : null}
        </div>
      ) : (
        <>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-[var(--color-text)]">
            {copy.copyText}
          </p>
          {copy.hashtags.length > 0 ? (
            <p className="mt-3 text-xs font-semibold text-[var(--color-primary)]">
              {copy.hashtags.map((tag) => `#${tag.replace(/^#/, "")}`).join(" ")}
            </p>
          ) : null}
        </>
      )}

      {onUpdateStatus ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={disabled || pending}
            onClick={() => {
              setClipboardError(null);
              const draft = onSave ? { copyText: draftText, hashtags: parsedHashtags } : undefined;
              void copyTextToClipboard(socialCopyClipboardText(copy, draft))
                .then(() => onUpdateStatus(copy.id, "copied"))
                .catch((error: unknown) => {
                  setClipboardError({
                    // admin-error-render-ok: the browser's clipboard error, never a session error
                    detail: error instanceof Error ? error.message : undefined,
                  });
                });
            }}
            className="inline-flex items-center gap-2 rounded-md border border-[var(--color-border)] px-2 py-1 text-xs font-semibold text-[var(--color-panel)] disabled:opacity-60"
          >
            <Copy className="h-3 w-3" />
            {text.copy}
          </button>
          <button
            type="button"
            disabled={disabled || pending}
            onClick={() => onUpdateStatus(copy.id, "archived")}
            className="inline-flex items-center gap-2 rounded-md border border-[var(--color-border)] px-2 py-1 text-xs font-semibold text-[var(--color-panel)] disabled:opacity-60"
          >
            <Check className="h-3 w-3" />
            {text.archive}
          </button>
        </div>
      ) : null}
    </article>
  );
}
