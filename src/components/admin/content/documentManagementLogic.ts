import type { DocumentAsset } from "../../../lib/documents/types";

type PageAfterDeleteInput = {
  page: number;
  total: number;
  pageSize: number;
};

export function pageAfterDelete({ page, total, pageSize }: PageAfterDeleteInput) {
  const remainingTotal = Math.max(0, total - 1);
  const remainingPages = Math.max(1, Math.ceil(remainingTotal / pageSize));
  return Math.min(page, remainingPages);
}

type PageResult<T> = {
  items: T[];
  total: number;
};

export async function fetchAllAnnualReportAssets<T>(
  fetchPage: (page: number, pageSize: number) => Promise<PageResult<T>>,
) {
  const pageSize = 100;
  const items: T[] = [];
  let page = 1;
  let total = Number.POSITIVE_INFINITY;

  while (items.length < total) {
    const result = await fetchPage(page, pageSize);
    items.push(...result.items);
    total = result.total;
    if (result.items.length === 0) break;
    page += 1;
  }

  return items;
}

/** Matches the title maximum in `lib/documents/schemas.ts`; the edit field stops staff there first. */
export const DOCUMENT_TITLE_MAX_LENGTH = 180;

/** Matches the annual report title maximum in `lib/documents/schemas.ts`. */
export const ANNUAL_REPORT_TITLE_MAX_LENGTH = 180;

/**
 * What a PATCH sends for a corrected document title. A blank title and the stored title are both
 * refusals, so the screen can disable Save instead of sending a request that changes nothing.
 */
export function documentTitleUpdate(currentTitle: string, draftTitle: string) {
  const title = draftTitle.trim();
  if (!title) return { ok: false as const, reason: "empty" as const };
  if (title === currentTitle) return { ok: false as const, reason: "unchanged" as const };
  return { ok: true as const, body: { title } };
}

export type AnnualReportEditFields = {
  title: string;
  yearLabel: string;
  documentAssetId: string;
};

/**
 * The body for a corrected annual report: only the fields the staff member changed, so the
 * publication rules in `service.ts` see exactly what the form means. A blank title, year or PDF
 * is reported in `invalidFields` and never sent.
 */
export function annualReportUpdateBody(
  current: AnnualReportEditFields,
  draft: AnnualReportEditFields,
): {
  body: Record<string, string>;
  changed: boolean;
  invalidFields: Array<keyof AnnualReportEditFields>;
} {
  const title = draft.title.trim();
  const yearLabel = draft.yearLabel.trim();
  const body: Record<string, string> = {};
  const invalidFields: Array<keyof AnnualReportEditFields> = [];
  if (!title) invalidFields.push("title");
  if (!yearLabel) invalidFields.push("yearLabel");
  if (!draft.documentAssetId) invalidFields.push("documentAssetId");
  if (title && title !== current.title) body.title = title;
  if (yearLabel && yearLabel !== current.yearLabel) body.yearLabel = yearLabel;
  if (draft.documentAssetId && draft.documentAssetId !== current.documentAssetId) {
    body.documentAssetId = draft.documentAssetId;
  }
  return { body, changed: Object.keys(body).length > 0, invalidFields };
}

/**
 * The PDFs a report may be pointed at. `service.ts` requires a published PDF for a published
 * report, so the picker only offers those; a draft can use a draft PDF.
 */
export function eligibleAnnualReportPdfs(
  assets: readonly DocumentAsset[],
  reportIsPublished: boolean,
) {
  return assets.filter(
    (asset) => asset.kind === "annual_report" && (!reportIsPublished || asset.isPublished),
  );
}
