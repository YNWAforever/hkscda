/**
 * Turns parsed export rows into the preview the treasurer sees, without touching the
 * database. Everything here is pure so the duplicate and currency rules are unit
 * testable against the real file shapes.
 */
import {
  rowFingerprint,
  type ImportCurrency,
  type ImportPlatform,
  type ImportRowError,
  type ParsedImportRow,
} from "./profiles";

export const IMPORT_MIN_CENTS = 100;
export const IMPORT_MAX_CENTS = 50_000_000;
export const IMPORT_BATCH_MAX_CENTS = 500_000_000;

export type PreviewStatus =
  | "ok"
  | "duplicate_file"
  | "duplicate_row"
  | "already_imported"
  | "missing_email"
  | "invalid_amount"
  | "invalid_date"
  | "unsupported_currency"
  | "needs_fx_rate"
  | "amount_out_of_range";

export type PreviewRow = ParsedImportRow & {
  fingerprint: string | null;
  hkdCents: number | null;
  status: PreviewStatus;
};

export type PreviewSummary = {
  total: number;
  importable: number;
  duplicates: number;
  invalid: number;
  totalHkdCents: number;
  counts: Record<PreviewStatus, number>;
};

const ERROR_STATUS: Record<ImportRowError, PreviewStatus> = {
  missing_email: "missing_email",
  invalid_amount: "invalid_amount",
  invalid_date: "invalid_date",
  unsupported_currency: "unsupported_currency",
  unsupported_type: "invalid_amount",
};

/** HKD passes through; a foreign amount needs the batch rate the operator confirmed. */
export function convertToHkdCents(
  amountCents: number,
  currency: ImportCurrency,
  fxRate: number | null,
): number | null {
  if (currency === "HKD") return amountCents;
  if (fxRate === null || !Number.isFinite(fxRate) || fxRate <= 0) return null;
  return Math.round(amountCents * fxRate);
}

function emptyCounts(): Record<PreviewStatus, number> {
  return {
    ok: 0,
    duplicate_file: 0,
    duplicate_row: 0,
    already_imported: 0,
    missing_email: 0,
    invalid_amount: 0,
    invalid_date: 0,
    unsupported_currency: 0,
    needs_fx_rate: 0,
    amount_out_of_range: 0,
  };
}

export function buildImportPreview(input: {
  platform: ImportPlatform;
  rows: ParsedImportRow[];
  fxRate: number | null;
  duplicateFile: boolean;
  importedProviderRefs: ReadonlySet<string>;
  importedFingerprints: ReadonlySet<string>;
}): { rows: PreviewRow[]; summary: PreviewSummary } {
  const seenFingerprints = new Set<string>();
  const seenProviderRefs = new Set<string>();
  const counts = emptyCounts();
  let totalHkdCents = 0;
  let importable = 0;
  let duplicates = 0;
  let invalid = 0;

  const rows = input.rows.map<PreviewRow>((row) => {
    const fingerprint =
      row.donorEmail && row.amountCents !== null && row.donationAt
        ? rowFingerprint({
            platform: input.platform,
            donorEmail: row.donorEmail,
            amountCents: row.amountCents,
            donationAt: row.donationAt,
          })
        : null;

    const hkdCents =
      row.amountCents !== null && row.currency
        ? convertToHkdCents(row.amountCents, row.currency, input.fxRate)
        : null;

    const status = ((): PreviewStatus => {
      if (input.duplicateFile) return "duplicate_file";
      for (const error of row.errors) {
        const mapped = ERROR_STATUS[error];
        if (mapped !== "invalid_amount" || row.amountCents === null) return mapped;
      }
      if (row.amountCents === null) return "invalid_amount";
      if (!row.donationAt) return "invalid_date";
      if (!row.donorEmail) return "missing_email";
      if (!row.currency) return "unsupported_currency";
      if (hkdCents === null) return "needs_fx_rate";
      if (hkdCents < IMPORT_MIN_CENTS || hkdCents > IMPORT_MAX_CENTS) return "amount_out_of_range";
      if (row.providerRef && input.importedProviderRefs.has(row.providerRef))
        return "duplicate_row";
      if (row.providerRef && seenProviderRefs.has(row.providerRef)) return "duplicate_row";
      if (fingerprint && input.importedFingerprints.has(fingerprint)) return "already_imported";
      if (fingerprint && seenFingerprints.has(fingerprint)) return "duplicate_row";
      return "ok";
    })();

    if (row.providerRef) seenProviderRefs.add(row.providerRef);
    if (fingerprint) seenFingerprints.add(fingerprint);

    counts[status] += 1;
    if (status === "ok") {
      importable += 1;
      totalHkdCents += hkdCents ?? 0;
    } else if (
      status === "duplicate_row" ||
      status === "already_imported" ||
      status === "duplicate_file"
    ) {
      duplicates += 1;
    } else {
      invalid += 1;
    }

    return { ...row, fingerprint, hkdCents, status };
  });

  return {
    rows,
    summary: { total: rows.length, importable, duplicates, invalid, totalHkdCents, counts },
  };
}

export function previewNeedsFxRate(summary: PreviewSummary): boolean {
  return summary.counts.needs_fx_rate > 0;
}

export function previewExceedsBatchLimit(summary: PreviewSummary): boolean {
  return summary.totalHkdCents > IMPORT_BATCH_MAX_CENTS;
}

/** Whether the rows actually being imported together exceed the per-batch HKD ceiling. */
export function selectionExceedsBatchLimit(rows: readonly Pick<PreviewRow, "hkdCents">[]): boolean {
  return rows.reduce((sum, row) => sum + (row.hkdCents ?? 0), 0) > IMPORT_BATCH_MAX_CENTS;
}

export function selectableRows(rows: PreviewRow[]): PreviewRow[] {
  return rows.filter((row) => row.status === "ok");
}
