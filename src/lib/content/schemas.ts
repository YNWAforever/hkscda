import { isSafePublicHref } from "./publicHref";
import { z } from "zod";
import {
  CONTENT_CHILD_TEXT_MAX,
  CONTENT_SLUG_MAX,
  CONTENT_SLUG_PATTERN,
  CONTENT_SUMMARY_MAX,
  CONTENT_TEXT_MAX,
  CONTENT_TITLE_MAX,
} from "./limits";
import {
  animalStoryTypes,
  contentLinkRelationships,
  contentLinkTypes,
  contentStatuses,
  contentTypes,
  notificationDraftStatuses,
  rescuePublicStatuses,
  socialCopyStatuses,
  socialPlatforms,
  storyUpdateKinds,
  storyUpdateVisibilities,
} from "./types";

const trimmed = z.string().trim();
const optionalTrimmed = z
  .string()
  .optional()
  .nullable()
  .transform((value) => {
    const next = value?.trim();
    return next ? next : null;
  });

/** `optionalTrimmed` with a length limit on the trimmed text (BUG-73). */
function optionalTrimmedMax(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((value) => (value ? value : null));
}

export { isSafePublicHref } from "./publicHref";

/** A search box value: an absent, blank or untrimmed string becomes undefined (an optional key). */
const searchText = z
  .string()
  .trim()
  .transform((value) => (value ? value : undefined))
  .optional();

const optionalSafePublicHref = optionalTrimmed.refine(
  (value) => value === null || isSafePublicHref(value),
  "CTA URL must be an http(s) URL or a root-relative path",
);

function numberFromInput(schema: z.ZodNumber) {
  return z.preprocess((value) => {
    if (typeof value === "string" && value.trim() !== "") return Number(value);
    return value;
  }, schema);
}

const boundedPage = numberFromInput(z.number().int().min(1)).catch(1);
const boundedPageSize = numberFromInput(z.number().int().min(1))
  .catch(25)
  .transform((value) => Math.min(value, 50));

export const contentSearchSchema = z.object({
  q: searchText,
  type: z.enum(contentTypes).optional(),
  status: z.enum(contentStatuses).optional(),
  animalType: z.enum(animalStoryTypes).optional(),
  publicStatus: z.enum(rescuePublicStatuses).optional(),
  rescueRegion: searchText,
  page: boundedPage.default(1),
  pageSize: boundedPageSize.default(25),
});

export const adminContentSearchSchema = contentSearchSchema.extend({
  publishedFrom: z.string().date().optional(),
  publishedTo: z.string().date().optional(),
  mapVisibility: z.enum(["on", "off"]).optional(),
  hasUpdate: z.enum(["yes", "no"]).optional(),
  draftState: z.enum(notificationDraftStatuses).optional(),
});

export type AdminContentSearch = z.infer<typeof adminContentSearchSchema>;

export const publicContentSearchSchema = contentSearchSchema.extend({
  status: z.literal("published").optional().default("published"),
  isFeatured: z.boolean().optional(),
});

export const contentInputSchema = z.object({
  type: z.enum(contentTypes),
  slug: trimmed.min(1).max(CONTENT_SLUG_MAX).regex(CONTENT_SLUG_PATTERN),
  title: trimmed.min(1).max(CONTENT_TITLE_MAX),
  subtitle: optionalTrimmedMax(CONTENT_TEXT_MAX.subtitle),
  summary: trimmed.min(1).max(CONTENT_SUMMARY_MAX),
  body: optionalTrimmedMax(CONTENT_TEXT_MAX.body),
  coverMediaId: z.string().uuid().nullable().optional().default(null),
  status: z.enum(contentStatuses).default("draft"),
  publishedAt: z.string().datetime().nullable().optional().default(null),
  ctaLabel: optionalTrimmedMax(CONTENT_TEXT_MAX.ctaLabel),
  ctaUrl: optionalSafePublicHref,
  seoTitle: optionalTrimmedMax(CONTENT_TEXT_MAX.seoTitle),
  seoDescription: optionalTrimmedMax(CONTENT_TEXT_MAX.seoDescription),
  ogTitle: optionalTrimmedMax(CONTENT_TEXT_MAX.ogTitle),
  ogDescription: optionalTrimmedMax(CONTENT_TEXT_MAX.ogDescription),
});

/**
 * A PATCH body: every field optional and none applies its own default. zod 4 keeps an inner
 * default when a field is made optional (`.partial()`), so an empty PATCH would parse to the
 * defaults (`coverMediaId: null` and so on) and overwrite fields the caller did not send.
 */
export const contentUpdateSchema = z.object({
  type: z.enum(contentTypes).optional(),
  slug: trimmed.min(1).max(CONTENT_SLUG_MAX).regex(CONTENT_SLUG_PATTERN).optional(),
  title: trimmed.min(1).max(CONTENT_TITLE_MAX).optional(),
  subtitle: optionalTrimmedMax(CONTENT_TEXT_MAX.subtitle).optional(),
  summary: trimmed.min(1).max(CONTENT_SUMMARY_MAX).optional(),
  body: optionalTrimmedMax(CONTENT_TEXT_MAX.body).optional(),
  coverMediaId: z.string().uuid().nullable().optional(),
  status: z.enum(contentStatuses).optional(),
  publishedAt: z.string().datetime().nullable().optional(),
  ctaLabel: optionalTrimmedMax(CONTENT_TEXT_MAX.ctaLabel).optional(),
  ctaUrl: optionalSafePublicHref.optional(),
  seoTitle: optionalTrimmedMax(CONTENT_TEXT_MAX.seoTitle).optional(),
  seoDescription: optionalTrimmedMax(CONTENT_TEXT_MAX.seoDescription).optional(),
  ogTitle: optionalTrimmedMax(CONTENT_TEXT_MAX.ogTitle).optional(),
  ogDescription: optionalTrimmedMax(CONTENT_TEXT_MAX.ogDescription).optional(),
});

/**
 * The slug of a public story page request (`getPublicStory`, `getRelatedStories`). It allows
 * every slug `contentInputSchema` does, so a published story's page always loads (BUG-70).
 */
export const publicStorySlugInputSchema = z.object({
  slug: trimmed.min(1).max(CONTENT_SLUG_MAX),
});

export const storyProfileInputSchema = z.object({
  animalType: z.enum(animalStoryTypes),
  publicStatus: z.enum(rescuePublicStatuses),
  rescueRegion: trimmed.min(1).max(80),
  rescueDate: z.string().date().nullable().optional().default(null),
  showOnMap: z.boolean().default(false),
  publicMapLabel: optionalTrimmed,
  publicLat: numberFromInput(z.number().min(-90).max(90)).nullable().optional().default(null),
  publicLng: numberFromInput(z.number().min(-180).max(180)).nullable().optional().default(null),
  internalAddress: optionalTrimmedMax(CONTENT_CHILD_TEXT_MAX.internalAddress),
  internalLocationNotes: optionalTrimmedMax(CONTENT_CHILD_TEXT_MAX.internalLocationNotes),
  isFeatured: z.boolean().default(false),
});

export const storyUpdateInputSchema = z.object({
  kind: z.enum(storyUpdateKinds),
  title: trimmed.min(1).max(180),
  body: optionalTrimmedMax(CONTENT_CHILD_TEXT_MAX.storyUpdateBody),
  occurredAt: z.string().datetime(),
  visibility: z.enum(storyUpdateVisibilities).default("public"),
  shouldGenerateAdopterDrafts: z.boolean().default(false),
});

/**
 * Correct one existing story update in place (UX round 2, #8). The caller sends only the fields the
 * staff member changed, so an edit to the body cannot rewrite the original timestamp's seconds and
 * an edit to the title cannot rewrite the visibility; the row id is the only required field.
 */
export const storyUpdateEditSchema = z
  .object({
    updateId: z.string().uuid(),
    kind: z.enum(storyUpdateKinds).optional(),
    title: trimmed.min(1).max(180).optional(),
    body: optionalTrimmedMax(CONTENT_CHILD_TEXT_MAX.storyUpdateBody).optional(),
    occurredAt: z.string().datetime().optional(),
    visibility: z.enum(storyUpdateVisibilities).optional(),
  })
  .refine((value) => Object.keys(value).length > 1, {
    message: "Provide at least one field to change",
  });

export const CONTENT_MEDIA_BUCKET = "content-media";
export const MAX_CONTENT_MEDIA_BYTES = 8 * 1024 * 1024;
export const CONTENT_MEDIA_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

const contentMediaPathSchema = z
  .string()
  .trim()
  .min(1)
  .max(400)
  .refine((path) => !path.startsWith("/"), "Storage paths cannot start with a slash")
  .refine((path) => !path.includes(".."), "Storage paths cannot include parent traversal")
  .refine(
    (path) => /\.(jpe?g|png|webp)$/i.test(path),
    "Storage paths must end in .jpg, .jpeg, .png, or .webp",
  );

export const contentMediaInputSchema = z.object({
  storyUpdateId: z.string().uuid().nullable().optional().default(null),
  storagePath: contentMediaPathSchema,
  altText: trimmed.min(1).max(180),
  caption: optionalTrimmedMax(CONTENT_CHILD_TEXT_MAX.mediaCaption),
  sortOrder: numberFromInput(z.number().int().min(0)).optional().default(0),
  isCover: z.boolean().default(false),
});

export const contentMediaUploadTargetSchema = z.object({
  objectPath: contentMediaPathSchema,
  mimeType: z.enum(CONTENT_MEDIA_MIME_TYPES),
  byteSize: z.coerce.number().int().min(1).max(MAX_CONTENT_MEDIA_BYTES),
  storyUpdateId: z.string().uuid().nullable().optional().default(null),
});

/**
 * Correct one existing photo's metadata in place (UX round 2, #9): no file is uploaded or replaced,
 * and only the fields the staff member changed are sent, so editing another photo's alt text cannot
 * reassert an old cover choice.
 */
export const contentMediaEditSchema = z
  .object({
    mediaId: z.string().uuid(),
    altText: trimmed.min(1).max(180).optional(),
    caption: optionalTrimmedMax(CONTENT_CHILD_TEXT_MAX.mediaCaption).optional(),
    isCover: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 1, {
    message: "Provide at least one field to change",
  });

export const contentLinkInputSchema = z.object({
  linkedType: z.enum(contentLinkTypes),
  linkedId: z.string().uuid(),
  relationship: z.enum(contentLinkRelationships).default("other"),
});

export const linkSearchSchema = z.object({
  linkedType: z.enum(contentLinkTypes),
  q: trimmed.min(1).max(100),
  limit: numberFromInput(z.number().int().min(1))
    .catch(20)
    .transform((value) => Math.min(value, 20)),
});

export const socialCopyStatusSchema = z.object({
  status: z.enum(socialCopyStatuses),
});

export const socialCopyUpdateSchema = z
  .object({
    status: z.enum(socialCopyStatuses).optional(),
    copyText: trimmed.min(1).max(10000).optional(),
    hashtags: z.array(trimmed.min(1).max(60)).max(30).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide a status, copyText, or hashtags",
  });

export const notificationDraftStatusSchema = z.object({
  status: z.enum(notificationDraftStatuses),
});

export const socialCopyGenerateSchema = z.object({
  platform: z.enum(socialPlatforms).optional(),
  storyUpdateId: z.string().uuid().nullable().optional().default(null),
});

export type ContentSearch = z.infer<typeof contentSearchSchema>;
export type PublicContentSearch = z.infer<typeof publicContentSearchSchema>;
export type ContentInput = z.infer<typeof contentInputSchema>;
export type StoryProfileInput = z.infer<typeof storyProfileInputSchema>;
export type StoryUpdateInput = z.infer<typeof storyUpdateInputSchema>;
export type StoryUpdateEditInput = z.infer<typeof storyUpdateEditSchema>;
export type ContentMediaInput = z.infer<typeof contentMediaInputSchema>;
export type ContentMediaEditInput = z.infer<typeof contentMediaEditSchema>;
export type ContentMediaUploadTargetInput = z.infer<typeof contentMediaUploadTargetSchema>;
export type ContentLinkInput = z.infer<typeof contentLinkInputSchema>;
export type LinkSearch = z.infer<typeof linkSearchSchema>;
export type SocialCopyStatusInput = z.infer<typeof socialCopyStatusSchema>;
export type SocialCopyUpdateInput = z.infer<typeof socialCopyUpdateSchema>;
export type NotificationDraftStatusInput = z.infer<typeof notificationDraftStatusSchema>;
export type SocialCopyGenerateInput = z.infer<typeof socialCopyGenerateSchema>;
