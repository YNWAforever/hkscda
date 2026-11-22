/**
 * Column profiles for the external donation exports that HKSCDA receives.
 *
 * Give Asia ships a workbook whose first row is a title, so the header is found by
 * looking for the row that carries the platform's columns rather than assuming row 1.
 * The Alipay export is a plain CSV. Both are normalised into the same row shape so the
 * preview and the database never learn platform-specific column names.
 */
import { createHash } from "node:crypto";

export const IMPORT_PLATFORMS = ["give_asia", "alipay"] as const;
export type ImportPlatform = (typeof IMPORT_PLATFORMS)[number];

export const IMPORT_CURRENCIES = ["HKD", "USD"] as const;
export type ImportCurrency = (typeof IMPORT_CURRENCIES)[number];

export type ImportRowError =
  | "missing_email"
  | "invalid_amount"
  | "invalid_date"
  | "unsupported_currency"
  | "unsupported_type";

export type ParsedImportRow = {
  ordinal: number;
  donorName: string | null;
  donorEmail: string | null;
  donorPhone: string | null;
  donorAddress: string | null;
  providerRef: string | null;
  /** Amount in the export currency, in cents. */
  amountCents: number | null;
  currency: ImportCurrency | null;
  donationAt: string | null;
  purposeLabel: string | null;
  recurring: boolean;
  raw: Record<string, string>;
  errors: ImportRowError[];
};

type Profile = {
  platform: ImportPlatform;
  /** Normalised header names that identify the export. */
  requiredHeaders: string[];
  donorName: string[];
  donorEmail: string[];
  donorPhone: string[];
  donorAddress: string[];
  providerRef: string[];
  amount: string[];
  currency: string[];
  donationAt: string[];
  purposeLabel: string[];
  type: string[];
};

const PROFILES: Record<ImportPlatform, Profile> = {
  give_asia: {
    platform: "give_asia",
    requiredHeaders: ["time in utc", "donation", "id", "donor email"],
    donorName: ["donor name"],
    donorEmail: ["donor email"],
    donorPhone: ["donor phone"],
    donorAddress: ["地址"],
    providerRef: ["id"],
    amount: ["donation"],
    currency: ["currency"],
    donationAt: ["time in utc"],
    purposeLabel: ["recipient campaign", "package summary"],
    type: ["type"],
  },
  alipay: {
    platform: "alipay",
    requiredHeaders: ["time of request", "donate amount", "email address", "donor name"],
    donorName: ["donor name"],
    donorEmail: ["email address"],
    donorPhone: ["phone"],
    donorAddress: ["portal address"],
    providerRef: ["transaction id"],
    amount: ["donate amount"],
    currency: [],
    donationAt: ["time of request"],
    purposeLabel: ["receipt header"],
    type: ["type"],
  },
};

/** Lowercase, strip punctuation and collapse spaces so header matching is forgiving. */
export function normaliseHeaderName(value: string): string {
  return value
    .replace(/^\uFEFF/u, "")
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/gu, " ")
    .trim();
}

export function normaliseCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).replace(/\s+/gu, " ").trim();
}

function headerLookup(headers: string[]) {
  const index = new Map<string, number>();
  headers.forEach((header, position) => {
    const key = normaliseHeaderName(header);
    if (key && !index.has(key)) index.set(key, position);
  });
  return index;
}

export function detectImportPlatform(matrix: string[][]): ImportPlatform | null {
  for (const row of matrix.slice(0, 10)) {
    const lookup = headerLookup(row);
    for (const platform of IMPORT_PLATFORMS) {
      const profile = PROFILES[platform];
      if (profile.requiredHeaders.every((header) => lookup.has(header))) return platform;
    }
  }
  return null;
}

function findHeaderRow(matrix: string[][], platform: ImportPlatform): number {
  const profile = PROFILES[platform];
  for (let index = 0; index < Math.min(matrix.length, 10); index += 1) {
    const lookup = headerLookup(matrix[index] ?? []);
    if (profile.requiredHeaders.every((header) => lookup.has(header))) return index;
  }
  return -1;
}

function pick(row: string[], lookup: Map<string, number>, names: string[]): string | null {
  for (const name of names) {
    const position = lookup.get(normaliseHeaderName(name));
    if (position === undefined) continue;
    const value = normaliseCell(row[position]);
    if (value) return value;
  }
  return null;
}

/** `US$1,000 ` and `100.00` both become integer cents; anything else returns null. */
export function parseAmountCents(value: string): number | null {
  const cleaned = value.replace(/[^0-9.,-]/gu, "").replace(/,/gu, "");
  if (!cleaned) return null;
  const amount = Number(cleaned);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100);
}

export function parseImportCurrency(
  amountText: string,
  declared: string | null,
): ImportCurrency | null {
  const declaredUpper = (declared ?? "").toUpperCase();
  if ((IMPORT_CURRENCIES as readonly string[]).includes(declaredUpper)) {
    return declaredUpper as ImportCurrency;
  }
  const prefix = amountText.toUpperCase();
  if (prefix.includes("US$") || prefix.includes("USD")) return "USD";
  if (prefix.includes("HK$") || prefix.includes("HKD")) return "HKD";
  return null;
}

/** Give Asia writes `2026-10-05 15:51:01` in UTC; Alipay writes a full ISO instant. */
export function parseDonationTimestamp(value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  const normalised = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/u.test(text)
    ? text.replace(" ", "T") + "Z"
    : text;
  const date = new Date(normalised);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

/**
 * A provider reference is only trusted when it has the shape the platform really
 * issues. Give Asia uses `recur/3394937/BHYI0`-style ids; Alipay writes long digit
 * strings, and Excel rewrote that column as scientific notation, so `2.02608E+27` is
 * treated as absent rather than as an identifier.
 */
export function normaliseProviderRef(
  value: string | null,
  platform: ImportPlatform,
): string | null {
  if (!value) return null;
  const text = value.trim();
  if (!text) return null;
  if (platform === "give_asia") {
    // Most ids look like `recur/3394937/BHYI0`; a few rows in the real export are just
    // `3392183/7AEGO`, so the kind prefix is optional but the two segments are not.
    return /^(?:(?:recur|oneoff)\/)?[A-Za-z0-9]+\/[A-Za-z0-9]+$/u.test(text) ? text : null;
  }
  if (text.includes("+") || /e\+/iu.test(text)) return null;
  const digits = text.replace(/[^0-9]/gu, "");
  if (digits.length < 16 || digits.length > 32) return null;
  return digits;
}

export function rowFingerprint(input: {
  platform: ImportPlatform;
  donorEmail: string;
  amountCents: number;
  donationAt: string;
}): string {
  return createHash("sha256")
    .update(
      [
        input.platform,
        input.donorEmail.trim().toLowerCase(),
        String(input.amountCents),
        input.donationAt,
      ].join("|"),
    )
    .digest("hex");
}

export function parseImportRows(input: {
  platform: ImportPlatform;
  matrix: string[][];
}): ParsedImportRow[] {
  const profile = PROFILES[input.platform];
  const headerRow = findHeaderRow(input.matrix, input.platform);
  if (headerRow < 0) return [];
  const headers = input.matrix[headerRow] ?? [];
  const lookup = headerLookup(headers);
  const rows: ParsedImportRow[] = [];

  for (let index = headerRow + 1; index < input.matrix.length; index += 1) {
    const cell = input.matrix[index] ?? [];
    if (cell.every((value) => !normaliseCell(value))) continue;
    const raw: Record<string, string> = {};
    headers.forEach((header, position) => {
      const key = normaliseHeaderName(header);
      if (key) raw[key] = normaliseCell(cell[position]);
    });

    const amountText = pick(cell, lookup, profile.amount) ?? "";
    const declaredCurrency = pick(cell, lookup, profile.currency);
    const currency = parseImportCurrency(amountText, declaredCurrency);
    const amountCents = parseAmountCents(amountText);
    const donationAt = parseDonationTimestamp(pick(cell, lookup, profile.donationAt) ?? "");
    const email = pick(cell, lookup, profile.donorEmail)?.toLowerCase() ?? null;
    const typeText = (pick(cell, lookup, profile.type) ?? "").toLowerCase();

    const errors: ImportRowError[] = [];
    if (!email) errors.push("missing_email");
    if (amountCents === null) errors.push("invalid_amount");
    if (!donationAt) errors.push("invalid_date");
    if (!currency) errors.push("unsupported_currency");

    rows.push({
      ordinal: index - headerRow,
      donorName: pick(cell, lookup, profile.donorName),
      donorEmail: email,
      donorPhone: pick(cell, lookup, profile.donorPhone),
      donorAddress: pick(cell, lookup, profile.donorAddress),
      providerRef: normaliseProviderRef(pick(cell, lookup, profile.providerRef), input.platform),
      amountCents,
      currency,
      donationAt,
      purposeLabel: pick(cell, lookup, profile.purposeLabel),
      recurring: typeText.startsWith("recurring"),
      raw,
      errors,
    });
  }

  return rows;
}

export function importPlatformLabel(platform: ImportPlatform): string {
  return platform === "give_asia" ? "Give Asia" : "Alipay";
}
