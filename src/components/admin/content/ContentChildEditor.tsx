import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Pencil, Save, X } from "lucide-react";

import { CONTENT_CHILD_TEXT_MAX, CONTENT_TITLE_MAX } from "../../../lib/content/limits";
import type {
  ContentMedia,
  StoryUpdate,
  StoryUpdateKind,
  StoryUpdateVisibility,
} from "../../../lib/content/types";
import { useAdminCopy } from "../i18n/copy";
import { contentCommonCopy } from "./contentCommonCopy";
import { contentChildCopy } from "./contentChildCopy";
import {
  contentChildErrorKey,
  contentMediaEditDelta,
  contentMediaEditForm,
  hasEditValues,
  storyUpdateEditDelta,
  storyUpdateEditForm,
  type ContentChildErrorKey,
  type ContentMediaEditValues,
  type StoryUpdateEditValues,
} from "./contentChildLogic";
import { useEditorForm } from "./useEditorForm";

export type {
  ContentMediaEditForm,
  ContentMediaEditValues,
  StoryUpdateEditForm,
  StoryUpdateEditValues,
} from "./contentChildLogic";

const fieldClass =
  "w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2";

function EditField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm font-semibold text-[var(--color-panel)]">
      {label}
      <span className="mt-1 block font-normal">{children}</span>
    </label>
  );
}

/**
 * Correct one existing story update in place (UX round 2, #8): body, effective time, visibility and
 * the other authoring fields, without restoring a whole revision (which would also rewind the
 * article body and every other update). The PATCH is a sparse delta, so a title edit keeps the
 * original timestamp and a body edit keeps the visibility that a colleague may have changed.
 */
export function StoryUpdateEditor({
  update,
  disabled = false,
  body,
  bodyLoading,
  bodyFailed,
  onLoadBody,
  onSave,
}: {
  update: StoryUpdate;
  disabled?: boolean;
  /** A null body is still unloaded. The timeline shares the fetched text with its reader. */
  body: string | null;
  bodyLoading: boolean;
  bodyFailed: boolean;
  onLoadBody: () => void;
  onSave: (values: StoryUpdateEditValues) => Promise<void>;
}) {
  const copy = useAdminCopy(contentChildCopy);
  const common = useAdminCopy(contentCommonCopy);
  const panel = `updateEdit:${update.id}`;
  const [open, setOpen] = useState(false);
  const [bodyDraft, setBodyDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorKey, setErrorKey] = useState<ContentChildErrorKey | null>(null);
  const [invalidTime, setInvalidTime] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  const saved = useMemo(() => storyUpdateEditForm(update), [update]);
  const bodyDirty = bodyDraft !== null && bodyDraft !== body;
  const {
    form,
    setForm,
    dirty,
    update: updateField,
    markSaved,
  } = useEditorForm(panel, saved, bodyDirty);
  const baseline = useRef(saved);
  useEffect(() => {
    if (!dirty) baseline.current = saved;
  }, [dirty, saved]);

  const openEditor = () => {
    setOpen(true);
    setErrorKey(null);
    setInvalidTime(false);
    setDiscardOpen(false);
    if (body === null) onLoadBody();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const delta = storyUpdateEditDelta(
      { ...form, body: bodyDraft ?? body ?? "" },
      { ...baseline.current, body: body ?? "" },
    );
    if (delta.invalidOccurredAt) {
      setInvalidTime(true);
      return;
    }
    setInvalidTime(false);
    if (!hasEditValues(delta.values)) {
      setOpen(false);
      return;
    }
    setSaving(true);
    setErrorKey(null);
    try {
      await onSave(delta.values);
      setBodyDraft(null);
      markSaved();
      setOpen(false);
    } catch (error) {
      setErrorKey(contentChildErrorKey(error));
    } finally {
      setSaving(false);
    }
  };

  const requestClose = () => {
    if (!dirty) {
      setOpen(false);
      return;
    }
    setDiscardOpen(true);
  };

  const discard = () => {
    setForm(baseline.current);
    setBodyDraft(null);
    setDiscardOpen(false);
    setOpen(false);
  };

  if (!open) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={openEditor}
        className="mt-2 inline-flex items-center gap-2 rounded-md border border-[var(--color-border)] px-2 py-1 text-sm font-semibold text-[var(--color-panel)] disabled:opacity-60"
      >
        <Pencil className="h-3 w-3" />
        {copy.edit}
      </button>
    );
  }

  return (
    <form
      onSubmit={submit}
      className="mt-2 space-y-3 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-3"
    >
      <p className="text-sm font-bold text-[var(--color-panel)]">{copy.update.heading}</p>
      <div className="grid gap-3 md:grid-cols-2">
        <EditField label={copy.update.title}>
          <input
            required
            value={form.title}
            maxLength={CONTENT_TITLE_MAX}
            onChange={(event) => updateField("title", event.target.value)}
            disabled={disabled || saving}
            className={fieldClass}
          />
        </EditField>
        <EditField label={copy.update.kind}>
          <select
            value={form.kind}
            onChange={(event) => updateField("kind", event.target.value as StoryUpdateKind)}
            disabled={disabled || saving}
            className={fieldClass}
          >
            {(Object.keys(common.updateKinds) as StoryUpdateKind[]).map((kind) => (
              <option key={kind} value={kind}>
                {common.updateKinds[kind]}
              </option>
            ))}
          </select>
        </EditField>
        <EditField label={copy.update.occurredAt}>
          <input
            required
            type="datetime-local"
            value={form.occurredAt}
            onChange={(event) => updateField("occurredAt", event.target.value)}
            disabled={disabled || saving}
            className={fieldClass}
          />
        </EditField>
        <EditField label={copy.update.visibility}>
          <select
            value={form.visibility}
            onChange={(event) =>
              updateField("visibility", event.target.value as StoryUpdateVisibility)
            }
            disabled={disabled || saving}
            className={fieldClass}
          >
            {(["public", "internal"] as StoryUpdateVisibility[]).map((visibility) => (
              <option key={visibility} value={visibility}>
                {common.visibility[visibility]}
              </option>
            ))}
          </select>
        </EditField>
        <div className="md:col-span-2">
          <EditField label={copy.update.body}>
            <textarea
              value={bodyDraft ?? body ?? ""}
              maxLength={CONTENT_CHILD_TEXT_MAX.storyUpdateBody}
              onChange={(event) =>
                setBodyDraft(event.target.value === body ? null : event.target.value)
              }
              disabled={disabled || saving || body === null}
              rows={4}
              className={fieldClass}
            />
          </EditField>
          {body === null && bodyLoading ? (
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">{copy.loadingBody}</p>
          ) : null}
          {bodyFailed ? (
            <button
              type="button"
              onClick={onLoadBody}
              className="mt-1 text-sm font-semibold underline"
            >
              {copy.bodyFailed}
            </button>
          ) : null}
        </div>
      </div>
      {invalidTime ? (
        <p role="alert" className="text-sm font-semibold text-[var(--color-warning)]">
          {copy.invalidTime}
        </p>
      ) : null}
      {errorKey ? (
        <p role="alert" className="text-sm font-semibold text-[var(--color-warning)]">
          {copy.failed[errorKey]}
        </p>
      ) : null}
      {discardOpen ? (
        <p className="text-sm font-semibold text-[var(--color-warning)]">{copy.discardConfirm}</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={disabled || saving || !dirty}
          className="inline-flex items-center gap-2 rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-bold text-[var(--color-primary-foreground)] disabled:opacity-60"
        >
          <Save className="h-4 w-4" />
          {saving ? copy.saving : copy.save}
        </button>
        <button
          type="button"
          onClick={discardOpen ? discard : requestClose}
          disabled={disabled || saving}
          className="inline-flex items-center gap-2 rounded-md border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-panel)] disabled:opacity-60"
        >
          <X className="h-4 w-4" />
          {discardOpen ? copy.discard : copy.cancel}
        </button>
      </div>
    </form>
  );
}

/**
 * Correct one existing photo in place (UX round 2, #9): alt text, caption and cover choice, while
 * the photo id, storage path, file and media count stay exactly as they were (nothing is
 * re-uploaded). The quick cover button sends only `{ isCover }`, so saving another photo's alt text
 * can never reassert an old cover choice.
 */
export function ContentMediaEditor({
  media,
  linkedUpdate,
  disabled = false,
  onSave,
}: {
  media: ContentMedia;
  linkedUpdate?: StoryUpdate;
  disabled?: boolean;
  onSave?: (values: ContentMediaEditValues) => Promise<void>;
}) {
  const copy = useAdminCopy(contentChildCopy);
  const panel = `mediaEdit:${media.id}`;
  const coverInternal = linkedUpdate?.visibility === "internal";
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorKey, setErrorKey] = useState<ContentChildErrorKey | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);

  const saved = useMemo(() => contentMediaEditForm(media), [media]);
  const { form, setForm, dirty, update: updateField, markSaved } = useEditorForm(panel, saved);
  const baseline = useRef(saved);
  useEffect(() => {
    if (!dirty) baseline.current = saved;
  }, [dirty, saved]);

  const save = async (values: ContentMediaEditValues): Promise<boolean> => {
    if (!onSave || saving) return false;
    setSaving(true);
    setErrorKey(null);
    try {
      await onSave(values);
      return true;
    } catch (error) {
      setErrorKey(contentChildErrorKey(error));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const delta = contentMediaEditDelta(form, baseline.current);
    if (!hasEditValues(delta)) {
      setOpen(false);
      return;
    }
    if (await save(delta)) {
      markSaved();
      setOpen(false);
    }
  };

  const toggleCover = async () => {
    if (!onSave || saving) return;
    // No local cover flag is written here: the server response is authoritative and the refetched
    // media record becomes the new baseline, so a quick cover toggle never leaves a phantom dirty.
    await save({ isCover: !media.isCover });
  };

  const requestClose = () => {
    if (!dirty) {
      setOpen(false);
      return;
    }
    setDiscardOpen(true);
  };

  const discard = () => {
    setForm(baseline.current);
    setDiscardOpen(false);
    setOpen(false);
  };

  return (
    <article className="rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-3 text-sm">
      {media.url ? (
        <img
          src={media.url}
          alt={media.altText}
          className="mb-2 aspect-[16/9] w-full rounded-md object-cover"
        />
      ) : null}
      <p className="font-semibold text-[var(--color-panel)]">{media.altText}</p>
      {media.caption ? (
        <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--color-text-muted)]">
          {media.caption}
        </p>
      ) : null}
      <p className="break-all text-xs text-[var(--color-text-muted)]">{media.storagePath}</p>
      {media.isCover ? (
        <p className="mt-1 text-xs font-semibold text-[var(--color-primary)]">
          {copy.media.coverBadge}
        </p>
      ) : null}
      {onSave ? (
        <div className="mt-2 space-y-2">
          {!open ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={disabled || saving}
                onClick={() => {
                  setOpen(true);
                  setErrorKey(null);
                  setDiscardOpen(false);
                }}
                className="inline-flex items-center gap-2 rounded-md border border-[var(--color-border)] px-2 py-1 text-sm font-semibold text-[var(--color-panel)] disabled:opacity-60"
              >
                <Pencil className="h-3 w-3" />
                {copy.edit}
              </button>
              <button
                type="button"
                disabled={disabled || saving || (coverInternal && !media.isCover)}
                onClick={() => void toggleCover()}
                className="rounded-md border border-[var(--color-border)] px-2 py-1 text-sm font-semibold text-[var(--color-panel)] disabled:opacity-60"
              >
                {media.isCover ? copy.media.removeCover : copy.media.cover}
              </button>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-3">
              <p className="text-sm font-bold text-[var(--color-panel)]">{copy.media.heading}</p>
              <EditField label={copy.media.altText}>
                <input
                  required
                  value={form.altText}
                  maxLength={CONTENT_TITLE_MAX}
                  onChange={(event) => updateField("altText", event.target.value)}
                  disabled={disabled || saving}
                  className={fieldClass}
                />
              </EditField>
              <EditField label={copy.media.caption}>
                <input
                  value={form.caption}
                  maxLength={CONTENT_CHILD_TEXT_MAX.mediaCaption}
                  onChange={(event) => updateField("caption", event.target.value)}
                  disabled={disabled || saving}
                  className={fieldClass}
                />
              </EditField>
              <label className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--color-panel)]">
                <input
                  type="checkbox"
                  checked={form.isCover}
                  disabled={disabled || saving || coverInternal}
                  onChange={(event) => updateField("isCover", event.target.checked)}
                />
                {copy.media.cover}
              </label>
              {coverInternal ? (
                <p className="text-sm text-[var(--color-text-muted)]">{copy.media.coverInternal}</p>
              ) : null}
              {discardOpen ? (
                <p className="text-sm font-semibold text-[var(--color-warning)]">
                  {copy.discardConfirm}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={disabled || saving || !dirty}
                  className="inline-flex items-center gap-2 rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-bold text-[var(--color-primary-foreground)] disabled:opacity-60"
                >
                  <Save className="h-4 w-4" />
                  {saving ? copy.saving : copy.save}
                </button>
                <button
                  type="button"
                  onClick={discardOpen ? discard : requestClose}
                  disabled={disabled || saving}
                  className="inline-flex items-center gap-2 rounded-md border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-panel)] disabled:opacity-60"
                >
                  <X className="h-4 w-4" />
                  {discardOpen ? copy.discard : copy.cancel}
                </button>
              </div>
            </form>
          )}
          {errorKey ? (
            <p role="alert" className="text-sm font-semibold text-[var(--color-warning)]">
              {copy.failed[errorKey]}
            </p>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
