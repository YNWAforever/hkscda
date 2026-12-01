import { useState } from "react";

import { Button } from "../../ui/button";
import { useAdminCopy } from "../i18n/copy";
import { publishBarCopy } from "./publishBarCopy";

export type PublishSource = "staff_on_site" | "medical_report" | "volunteer_report" | "other";

export type PublishRequest = { source: PublishSource; note: string };

export type PublishBarProps = {
  /** Unsaved edits or an in-flight save: publishing is refused until the draft is stored. */
  disabled: boolean;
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
};

/**
 * The publish step of the editors: one source, an optional note, and a publish button. The
 * source is recorded as the review evidence by the API, so staff no longer classify a version,
 * write evidence, record the review, preview and then publish as five separate actions.
 */
export function PublishBar({
  disabled,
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
}: PublishBarProps) {
  const copy = useAdminCopy(publishBarCopy);
  const [source, setSource] = useState<PublishSource>("staff_on_site");
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState(false);
  const [unpublishablePending, setUnpublishablePending] = useState(false);

  const submit = () => {
    if (disabled || pending) return;
    if (source === "other" && !note.trim()) {
      setNoteError(true);
      return;
    }
    setNoteError(false);
    void onPublish({ source, note: note.trim() });
  };

  return (
    <section className="space-y-3 rounded-lg border border-[var(--color-border)] p-4">
      <h2 className="font-bold">{copy.heading}</h2>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="block text-sm font-medium">
          {copy.sourceLabel}
          <select
            className="mt-1 block w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm"
            value={source}
            disabled={disabled || pending}
            onChange={(event) => {
              setSource(event.target.value as PublishSource);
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
            disabled={disabled || pending}
            onChange={(event) => {
              setNote(event.target.value);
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
      {published ? (
        <p role="status" className="text-sm text-[var(--color-success)]">
          {copy.published}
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
        <Button type="button" disabled={disabled || pending} onClick={submit}>
          {pending ? copy.publishing : copy.publish}
        </Button>
        {previewed ? <span className="text-sm">{copy.previewed}</span> : null}
      </div>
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
            disabled={disabled || unpublishablePending}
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
