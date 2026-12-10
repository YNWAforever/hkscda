import { useState } from "react";

import { Button } from "../../ui/button";
import { ConfirmActionDialog } from "../ConfirmActionDialog";
import { useAdminCopy } from "../i18n/copy";
import { publishBarCopy } from "./publishBarCopy";
import { publishGate } from "./publishGate";

export type PublishSource = "staff_on_site" | "medical_report" | "volunteer_report" | "other";

export type PublishRequest = { source: PublishSource; note: string };

export type PublishBarProps = {
  /** Unsaved edits or an in-flight save: publishing is refused until the draft is stored. */
  disabled: boolean;
  request: PublishRequest;
  onRequestChange: (request: PublishRequest) => void;
  blocked?: boolean;
  pending?: boolean;
  /** Set when the API refused because the stored revision moved. */
  stale?: boolean;
  mediaPending?: boolean;
  published?: boolean;
  /** Public page of the published record, offered after a successful publish. */
  publishedHref?: string;
  publishedLinks?: { href: string; label: string }[];
  onPreview?: () => void;
  previewed?: boolean;
  onPublish: (request: PublishRequest) => void | Promise<void>;
  onMarkUnpublishable?: () => void | Promise<void>;
  errorText?: string;
  noticeText?: string;
  /** Problems the confirm dialog lists before publishing, such as a version with no photo. */
  warnings?: string[];
};

/**
 * The publish step of the editors: one source, an optional note, and a publish button. The
 * source is recorded as the review evidence by the API, so staff no longer classify a version,
 * write evidence, record the review, preview and then publish as five separate actions.
 */
export function PublishBar({
  disabled,
  request: { source, note },
  onRequestChange,
  blocked = false,
  pending = false,
  stale = false,
  mediaPending = false,
  published = false,
  publishedHref,
  publishedLinks,
  onPreview,
  previewed = false,
  onPublish,
  onMarkUnpublishable,
  errorText,
  noticeText,
  warnings = [],
}: PublishBarProps) {
  const copy = useAdminCopy(publishBarCopy);
  const publishDisabled = disabled || pending || blocked || published;
  const { canPublish, needsPreview } = publishGate({
    disabled,
    pending,
    blocked,
    published,
    previewOffered: !!onPreview,
    previewed,
  });
  const unlisted = publishedLinks?.length === 0;
  const [noteError, setNoteError] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [unpublishablePending, setUnpublishablePending] = useState(false);

  const submit = () => {
    if (!canPublish) return;
    if (source === "other" && !note.trim()) {
      setNoteError(true);
      return;
    }
    setNoteError(false);
    setConfirming(true);
  };
  const consequence = [
    copy.confirm.consequence(copy.sources[source], note.trim()),
    ...warnings,
    unlisted ? copy.unlisted : "",
  ]
    .filter(Boolean)
    .join(copy.confirm.sentenceGap);

  return (
    <section className="space-y-3 rounded-lg border border-[var(--color-border)] p-4">
      <h2 className="font-bold">{copy.heading}</h2>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="block text-sm font-medium">
          {copy.sourceLabel}
          <select
            className="mt-1 block w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm"
            value={source}
            disabled={publishDisabled}
            onChange={(event) => {
              onRequestChange({ source: event.target.value as PublishSource, note });
              setNoteError(false);
            }}
          >
            {(["staff_on_site", "medical_report", "volunteer_report", "other"] as const).map(
              (value) => (
                <option key={value} value={value}>
                  {copy.sources[value]}
                </option>
              ),
            )}
          </select>
        </label>
        <label className="block flex-1 text-sm font-medium">
          {copy.noteLabel}
          <input
            className="mt-1 block w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm"
            value={note}
            maxLength={500}
            placeholder={copy.notePlaceholder}
            disabled={publishDisabled}
            onChange={(event) => {
              onRequestChange({ source, note: event.target.value });
              setNoteError(false);
            }}
          />
        </label>
      </div>
      {noteError ? (
        <p role="alert" className="text-sm text-[var(--color-accent)]">
          {copy.noteRequired}
        </p>
      ) : null}
      {disabled ? <p role="status">{copy.dirty}</p> : null}
      {stale ? (
        <p role="alert" className="text-sm text-[var(--color-accent)]">
          {copy.stale}
        </p>
      ) : null}
      {mediaPending ? (
        <p role="status" className="text-sm text-[var(--color-text-muted)]">
          {copy.mediaPending}
        </p>
      ) : null}
      {unlisted && !published && <p className="text-sm">{copy.unlisted}</p>}
      {published ? (
        <p role="status" className="text-sm text-[var(--color-success)]">
          {unlisted ? copy.publishedUnlisted : copy.published}
          {(
            publishedLinks ??
            (publishedHref ? [{ href: publishedHref, label: copy.viewPublic }] : [])
          ).map((link) => (
            <a
              key={link.href}
              className="ms-2 underline"
              href={link.href}
              target="_blank"
              rel="noreferrer"
            >
              {link.label}
            </a>
          ))}
        </p>
      ) : null}
      {noticeText ? (
        <p role="status" className="text-sm text-[var(--color-text-muted)]">
          {noticeText}
        </p>
      ) : null}
      {errorText ? (
        <p role="alert" className="text-sm text-[var(--color-accent)]">
          {errorText}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        {onPreview ? (
          <Button
            type="button"
            variant="secondary"
            disabled={disabled || pending}
            onClick={() => onPreview()}
          >
            {copy.preview}
          </Button>
        ) : null}
        <Button type="button" disabled={!canPublish} onClick={submit}>
          {pending ? copy.publishing : copy.publish}
        </Button>
        {previewed ? <span className="text-sm">{copy.previewed}</span> : null}
        {needsPreview ? (
          <span role="status" className="text-sm text-[var(--color-text-muted)]">
            {copy.previewFirst}
          </span>
        ) : null}
      </div>
      <ConfirmActionDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={copy.confirm.title}
        consequence={consequence}
        confirmLabel={copy.confirm.action}
        reason="none"
        onConfirm={async () => {
          await onPublish({ source, note: note.trim() });
        }}
      />
      {onMarkUnpublishable ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-[var(--color-text-muted)]">
            {copy.unpublishable.summary}
          </summary>
          <p className="mt-2 text-[var(--color-text-muted)]">{copy.unpublishable.note}</p>
          <Button
            type="button"
            variant="secondary"
            className="mt-2"
            disabled={disabled || pending || unpublishablePending}
            onClick={async () => {
              setUnpublishablePending(true);
              try {
                await onMarkUnpublishable();
              } finally {
                setUnpublishablePending(false);
              }
            }}
          >
            {copy.unpublishable.action}
          </Button>
        </details>
      ) : null}
    </section>
  );
}
