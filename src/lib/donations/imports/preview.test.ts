import { describe, expect, test } from "bun:test";

import {
  IMPORT_BATCH_MAX_CENTS,
  buildImportPreview,
  convertToHkdCents,
  previewExceedsBatchLimit,
  previewNeedsFxRate,
  selectableRows,
} from "./preview";
import { parseImportRows, type ParsedImportRow } from "./profiles";

function row(overrides: Partial<ParsedImportRow> = {}): ParsedImportRow {
  return {
    ordinal: 1,
    donorName: "Test Donor",
    donorEmail: "donor@example.invalid",
    donorPhone: null,
    donorAddress: null,
    providerRef: "1234567890123456",
    amountCents: 10_000,
    currency: "HKD",
    donationAt: "2026-10-05T15:51:01.000Z",
    purposeLabel: null,
    recurring: false,
    raw: {},
    errors: [],
    ...overrides,
  };
}

const emptyExisting = {
  importedProviderRefs: new Set<string>(),
  importedFingerprints: new Set<string>(),
};

describe("donation import preview", () => {
  test("converts a foreign amount with the batch rate and rounds to cents", () => {
    expect(convertToHkdCents(33_300, "USD", 7.8)).toBe(259_740);
    expect(convertToHkdCents(33_333, "USD", 7.8125)).toBe(260_414);
    expect(convertToHkdCents(10_000, "HKD", null)).toBe(10_000);
    expect(convertToHkdCents(33_300, "USD", null)).toBeNull();
    expect(convertToHkdCents(33_300, "USD", 0)).toBeNull();
  });

  test("marks every row when the whole file was already imported", () => {
    const { rows, summary } = buildImportPreview({
      platform: "give_asia",
      rows: [row(), row({ ordinal: 2, providerRef: null })],
      fxRate: null,
      duplicateFile: true,
      ...emptyExisting,
    });
    expect(rows.map((entry) => entry.status)).toEqual(["duplicate_file", "duplicate_file"]);
    expect(summary.duplicates).toBe(2);
    expect(summary.importable).toBe(0);
  });

  test("requires a rate for foreign rows but leaves HKD rows importable", () => {
    const { rows, summary } = buildImportPreview({
      platform: "alipay",
      rows: [
        row({ currency: "USD", amountCents: 33_300 }),
        row({ ordinal: 2, currency: "HKD", providerRef: null }),
      ],
      fxRate: null,
      duplicateFile: false,
      ...emptyExisting,
    });
    expect(rows[0]?.status).toBe("needs_fx_rate");
    expect(rows[1]?.status).toBe("ok");
    expect(rows[1]?.hkdCents).toBe(10_000);
    expect(previewNeedsFxRate(summary)).toBe(true);
  });

  test("flags a provider reference or fingerprint that already imported", () => {
    const { rows } = buildImportPreview({
      platform: "give_asia",
      rows: [row()],
      fxRate: null,
      duplicateFile: false,
      importedProviderRefs: new Set(["1234567890123456"]),
      importedFingerprints: new Set(),
    });
    expect(rows[0]?.status).toBe("duplicate_row");

    const byFingerprint = buildImportPreview({
      platform: "give_asia",
      rows: [row({ providerRef: null })],
      fxRate: null,
      duplicateFile: false,
      importedProviderRefs: new Set(),
      importedFingerprints: new Set([rows[0]!.fingerprint!]),
    });
    expect(byFingerprint.rows[0]?.status).toBe("already_imported");
  });

  test("treats a repeat inside one file as a duplicate row", () => {
    const { rows, summary } = buildImportPreview({
      platform: "give_asia",
      rows: [row({ providerRef: null }), row({ ordinal: 2, providerRef: null })],
      fxRate: null,
      duplicateFile: false,
      ...emptyExisting,
    });
    expect(rows[0]?.status).toBe("ok");
    expect(rows[1]?.status).toBe("duplicate_row");
    expect(summary.importable).toBe(1);
  });

  test("reports parse failures with the most specific status", () => {
    const { rows } = buildImportPreview({
      platform: "alipay",
      rows: [
        row({ donorEmail: null, errors: ["missing_email"] }),
        row({ ordinal: 2, amountCents: null, errors: ["invalid_amount"], providerRef: null }),
        row({ ordinal: 3, donationAt: null, errors: ["invalid_date"], providerRef: null }),
        row({ ordinal: 4, currency: null, errors: ["unsupported_currency"], providerRef: null }),
      ],
      fxRate: 7.8,
      duplicateFile: false,
      ...emptyExisting,
    });
    expect(rows.map((entry) => entry.status)).toEqual([
      "missing_email",
      "invalid_amount",
      "invalid_date",
      "unsupported_currency",
    ]);
  });

  test("rejects amounts outside the per-donation window", () => {
    const { rows } = buildImportPreview({
      platform: "give_asia",
      rows: [
        row({ amountCents: 50, providerRef: null }),
        row({ ordinal: 2, amountCents: 50_000_001, providerRef: null }),
      ],
      fxRate: null,
      duplicateFile: false,
      ...emptyExisting,
    });
    expect(rows.map((entry) => entry.status)).toEqual([
      "amount_out_of_range",
      "amount_out_of_range",
    ]);
  });

  test("sums the HK$ total and exposes only importable rows", () => {
    const { rows, summary } = buildImportPreview({
      platform: "give_asia",
      rows: [
        row({ amountCents: 10_000, providerRef: null }),
        row({ ordinal: 2, amountCents: 25_000, providerRef: null }),
        row({
          ordinal: 3,
          amountCents: 100,
          providerRef: null,
          donorEmail: null,
          errors: ["missing_email"],
        }),
      ],
      fxRate: null,
      duplicateFile: false,
      ...emptyExisting,
    });
    expect(summary.totalHkdCents).toBe(35_000);
    expect(selectableRows(rows)).toHaveLength(2);
    expect(previewExceedsBatchLimit(summary)).toBe(false);
    expect(
      previewExceedsBatchLimit({
        ...summary,
        totalHkdCents: IMPORT_BATCH_MAX_CENTS + 1,
      }),
    ).toBe(true);
  });

  test("parses a small Give Asia matrix end to end", () => {
    const matrix = [
      ["Time (in UTC)", "Donation", "Currency", "ID", "Donor Name", "Donor Email", "Type"],
      [
        "2026-10-05 15:51:01",
        "100.00",
        "HKD",
        "recur/3394937/BHYI0",
        "A",
        "a@example.invalid",
        "RECURRING every 1 month(s)",
      ],
      [
        "2026-10-05 14:45:26",
        "200.00",
        "HKD",
        "recur/3394820/5MBJD",
        "B",
        "b@example.invalid",
        "ONE OFF",
      ],
    ];
    const parsed = parseImportRows({ platform: "give_asia", matrix });
    const { summary } = buildImportPreview({
      platform: "give_asia",
      rows: parsed,
      fxRate: null,
      duplicateFile: false,
      ...emptyExisting,
    });
    expect(summary).toMatchObject({ total: 2, importable: 2, totalHkdCents: 30_000 });
  });
});
