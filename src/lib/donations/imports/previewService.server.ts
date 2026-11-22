/**
 * Reads an uploaded export and turns it into the preview the treasurer approves.
 * Nothing is written here: the confirm step re-derives everything from the same bytes,
 * so a modified client payload cannot change an amount.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { IMPORT_MAX_ROWS, decodeTextFile, parseDelimitedMatrix, sha256OfBytes } from "./parseFile";
import { looksLikeWorkbook, parseWorkbookMatrix } from "./parseWorkbook.server";
import { buildImportPreview, type PreviewRow, type PreviewSummary } from "./preview";
import {
  detectImportPlatform,
  parseImportRows,
  rowFingerprint,
  type ImportPlatform,
  type ParsedImportRow,
} from "./profiles";

export class ImportFileError extends Error {
  constructor(
    readonly code:
      | "unreadable_file"
      | "unrecognised_layout"
      | "platform_mismatch"
      | "empty_file"
      | "too_many_rows",
  ) {
    super(code);
    this.name = "ImportFileError";
  }
}

export type ParsedImportFile = {
  sha256: string;
  platform: ImportPlatform;
  rows: ParsedImportRow[];
};

export function parseImportFile(input: {
  bytes: Uint8Array;
  platform: ImportPlatform;
}): ParsedImportFile {
  if (input.bytes.byteLength === 0) throw new ImportFileError("empty_file");
  const matrix = looksLikeWorkbook(input.bytes)
    ? parseWorkbookMatrix(input.bytes)
    : parseDelimitedMatrix(decodeTextFile(input.bytes));
  if (matrix.length === 0) throw new ImportFileError("unreadable_file");

  const detected = detectImportPlatform(matrix);
  if (!detected) throw new ImportFileError("unrecognised_layout");
  if (detected !== input.platform) throw new ImportFileError("platform_mismatch");

  const rows = parseImportRows({ platform: input.platform, matrix });
  if (rows.length === 0) throw new ImportFileError("empty_file");
  if (rows.length > IMPORT_MAX_ROWS) throw new ImportFileError("too_many_rows");

  return { sha256: sha256OfBytes(input.bytes), platform: input.platform, rows };
}

const LOOKUP_CHUNK = 100;

async function collectChunked(
  values: string[],
  run: (
    chunk: string[],
  ) => PromiseLike<{ data: Array<Record<string, unknown>> | null; error: unknown }>,
  read: (record: Record<string, unknown>) => unknown,
): Promise<Set<string>> {
  const found = new Set<string>();
  const unique = [...new Set(values.filter(Boolean))];
  for (let index = 0; index < unique.length; index += LOOKUP_CHUNK) {
    const { data, error } = await run(unique.slice(index, index + LOOKUP_CHUNK));
    if (error) throw error;
    for (const record of data ?? []) {
      const value = read(record);
      if (typeof value === "string") found.add(value);
    }
  }
  return found;
}

export type StoredPreview = {
  sha256: string;
  fileName: string;
  platform: ImportPlatform;
  fxRate: number | null;
  duplicateFile: boolean;
  rows: PreviewRow[];
  summary: PreviewSummary;
  parsed: ParsedImportFile;
};

export async function buildStoredPreview(
  client: SupabaseClient,
  input: {
    platform: ImportPlatform;
    fileName: string;
    bytes: Uint8Array;
    fxRate: number | null;
  },
): Promise<StoredPreview> {
  const parsed = parseImportFile({ bytes: input.bytes, platform: input.platform });

  const { data: existingBatch, error: batchError } = await client
    .from("donation_import_batch")
    .select("id")
    .eq("file_sha256", parsed.sha256)
    .maybeSingle();
  if (batchError) throw batchError;

  const providerRefs = parsed.rows
    .map((row) => row.providerRef)
    .filter((value): value is string => Boolean(value));
  const fingerprints = parsed.rows
    .map((row) =>
      row.donorEmail && row.amountCents !== null && row.donationAt
        ? rowFingerprint({
            platform: input.platform,
            donorEmail: row.donorEmail,
            amountCents: row.amountCents,
            donationAt: row.donationAt,
          })
        : null,
    )
    .filter((value): value is string => Boolean(value));

  const importedProviderRefs = await collectChunked(
    providerRefs,
    (chunk) =>
      client
        .from("donation_import_row")
        .select("provider_ref")
        .eq("status", "imported")
        .in("provider_ref", chunk),
    (record) => record.provider_ref,
  );
  const paidProviderRefs = await collectChunked(
    providerRefs,
    (chunk) =>
      client
        .from("payment")
        .select("provider_ref")
        .in("provider", ["give_asia", "alipayhk"])
        .in("provider_ref", chunk),
    (record) => record.provider_ref,
  );
  const importedFingerprints = await collectChunked(
    fingerprints,
    (chunk) =>
      client
        .from("donation_import_row")
        .select("fingerprint")
        .eq("status", "imported")
        .in("fingerprint", chunk),
    (record) => record.fingerprint,
  );

  const preview = buildImportPreview({
    platform: input.platform,
    rows: parsed.rows,
    fxRate: input.fxRate,
    duplicateFile: Boolean(existingBatch),
    importedProviderRefs: new Set([...importedProviderRefs, ...paidProviderRefs]),
    importedFingerprints,
  });

  return {
    sha256: parsed.sha256,
    fileName: input.fileName,
    platform: input.platform,
    fxRate: input.fxRate,
    duplicateFile: Boolean(existingBatch),
    rows: preview.rows,
    summary: preview.summary,
    parsed,
  };
}
