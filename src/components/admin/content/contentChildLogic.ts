import type { ContentMedia, StoryUpdate } from "../../../lib/content/types";
import type { StoryUpdateKind, StoryUpdateVisibility } from "../../../lib/content/types";
import { formatIsoForDatetimeLocal, parseDatetimeLocalToIso } from "./contentAdminLogic";

/**
 * The fields a staff member edits on one existing story update (UX round 2, #8). `occurredAt` is the
 * browser's datetime-local value, in Hong Kong wall clock; it is converted to an ISO instant only
 * when that field actually changed, so editing the title or body never rewrites the timestamp's
 * seconds.
 */
export type StoryUpdateEditForm = {
  kind: StoryUpdateKind;
  title: string;
  body: string;
  occurredAt: string;
  visibility: StoryUpdateVisibility;
};

/** The sparse PATCH body for an existing story update: only fields the staff member changed. */
export type StoryUpdateEditValues = Partial<{
  kind: StoryUpdateKind;
  title: string;
  body: string;
  occurredAt: string;
  visibility: StoryUpdateVisibility;
}>;

/** The fields a staff member edits on one existing photo (UX round 2, #9). */
export type ContentMediaEditForm = {
  altText: string;
  caption: string;
  isCover: boolean;
};

/** The sparse PATCH body for an existing photo: only fields the staff member changed. */
export type ContentMediaEditValues = Partial<{
  altText: string;
  caption: string;
  isCover: boolean;
}>;

export function storyUpdateEditForm(update: StoryUpdate): StoryUpdateEditForm {
  return {
    kind: update.kind,
    title: update.title,
    body: update.body ?? "",
    occurredAt: formatIsoForDatetimeLocal(update.occurredAt),
    visibility: update.visibility,
  };
}

export type StoryUpdateDelta =
  | { values: StoryUpdateEditValues; invalidOccurredAt: false }
  | { values: StoryUpdateEditValues; invalidOccurredAt: true };

/**
 * The fields that differ from the values the form last showed as saved. A field changed back to its
 * saved value is not sent, so a no-op edit cannot bump the version or reassert anything a colleague
 * changed meanwhile.
 */
export function storyUpdateEditDelta(
  form: StoryUpdateEditForm,
  saved: StoryUpdateEditForm,
): StoryUpdateDelta {
  const values: StoryUpdateEditValues = {};
  if (form.kind !== saved.kind) values.kind = form.kind;
  if (form.title !== saved.title) values.title = form.title;
  if (form.body !== saved.body) values.body = form.body;
  if (form.visibility !== saved.visibility) values.visibility = form.visibility;
  if (form.occurredAt !== saved.occurredAt) {
    const iso = parseDatetimeLocalToIso(form.occurredAt);
    if (!iso) return { values, invalidOccurredAt: true };
    values.occurredAt = iso;
  }
  return { values, invalidOccurredAt: false };
}

export function contentMediaEditForm(media: ContentMedia): ContentMediaEditForm {
  return {
    altText: media.altText,
    caption: media.caption ?? "",
    isCover: media.isCover,
  };
}

/**
 * Only the changed photo metadata is sent. In particular, editing A's alt text never includes
 * `isCover`, so it cannot reassert A as the cover after B was made the cover (UX round 2, #9).
 */
export function contentMediaEditDelta(
  form: ContentMediaEditForm,
  saved: ContentMediaEditForm,
): ContentMediaEditValues {
  const values: ContentMediaEditValues = {};
  if (form.altText !== saved.altText) values.altText = form.altText;
  if (form.caption !== saved.caption) values.caption = form.caption;
  if (form.isCover !== saved.isCover) values.isCover = form.isCover;
  return values;
}

export function hasEditValues(values: object): boolean {
  return Object.keys(values).length > 0;
}

/**
 * The known refusals of a child-record edit, by the status/code the content API sends. The copy
 * module names each one; an unknown failure keeps a generic retry line.
 */
export type ContentChildErrorKey =
  | "conflict"
  | "not_found"
  | "invalid"
  | "media_cover_internal"
  | "generic";

export function contentChildErrorKey(error: unknown): ContentChildErrorKey {
  if (!error || typeof error !== "object") return "generic";
  const { status, code } = error as { status?: unknown; code?: unknown };
  if (code === "media_cover_internal") return "media_cover_internal";
  if (status === 409 || code === "conflict") return "conflict";
  if (status === 404 || code === "not_found") return "not_found";
  if (status === 400 || status === 422 || code === "invalid") return "invalid";
  return "generic";
}
