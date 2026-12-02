import type { ContentDetail } from "../../../lib/content/types";

/**
 * The fields the editor compares when another editor saved a newer version (audit #6). The
 * comparison used to show only the title, summary and body, so a conflict caused by a changed
 * publication owner looked like nothing had changed.
 */
export const CONTENT_CONFLICT_FIELDS = [
  "title",
  "slug",
  "type",
  "subtitle",
  "summary",
  "body",
  "ctaLabel",
  "ctaUrl",
  "seoTitle",
  "seoDescription",
  "ogTitle",
  "ogDescription",
  "contentClass",
  "sourceReference",
  "contentOwner",
  "effectiveFrom",
  "effectiveUntil",
] as const;

export type ContentConflictField = (typeof CONTENT_CONFLICT_FIELDS)[number];

/** The fields stored as instants, shown on the Hong Kong wall clock in the comparison. */
export const CONTENT_CONFLICT_DATETIME_FIELDS: readonly ContentConflictField[] = [
  "effectiveFrom",
  "effectiveUntil",
];

export type ContentConflictChange = {
  field: ContentConflictField;
  /** What this editor loaded before the other save. */
  before: string;
  /** What the server holds now. */
  latest: string;
};

/** The fields this comparison reads; a `ContentDetail` satisfies it as it is. */
export type ContentConflictSource = Pick<ContentDetail, ContentConflictField>;

/**
 * The fields another editor changed between the version this editor loaded and the latest one.
 * Only real differences are returned: an unchanged title must not make the comparison look like
 * a change, and a changed publication owner must not be hidden.
 */
export function contentConflictChanges(
  before: ContentConflictSource,
  latest: ContentConflictSource,
): ContentConflictChange[] {
  return CONTENT_CONFLICT_FIELDS.map((field) => ({
    field,
    before: before[field] ?? "",
    latest: latest[field] ?? "",
  })).filter((change) => change.before !== change.latest);
}
