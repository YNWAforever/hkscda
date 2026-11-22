/**
 * File-level parsing for donation exports: bounded size, delimiter sniffing and a
 * quoted-field reader that keeps commas inside donor addresses intact.
 */
import { createHash } from "node:crypto";

export const IMPORT_MAX_BYTES = 2 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 2000;

export function sha256OfBytes(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** UTF-8 with an optional BOM; a byte that UTF-8 cannot decode falls back to Latin-1. */
export function decodeTextFile(bytes: Uint8Array): string {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return text.replace(/^\uFEFF/u, "");
  } catch {
    return new TextDecoder("latin1").decode(bytes).replace(/^\uFEFF/u, "");
  }
}

const DELIMITERS = [",", "\t", ";"] as const;

export function detectDelimiter(text: string): (typeof DELIMITERS)[number] {
  const firstLine = text.split(/\r?\n/u).find((line) => line.trim().length > 0) ?? "";
  let best: (typeof DELIMITERS)[number] = ",";
  let bestCount = 0;
  for (const delimiter of DELIMITERS) {
    const count = firstLine.split(delimiter).length - 1;
    if (count > bestCount) {
      best = delimiter;
      bestCount = count;
    }
  }
  return best;
}

export function parseDelimitedMatrix(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += character;
      }
      continue;
    }
    if (character === '"') {
      quoted = true;
      continue;
    }
    if (character === delimiter) {
      row.push(field);
      field = "";
      continue;
    }
    if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      continue;
    }
    field += character;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

/** How many rows would actually be imported, ignoring the platform's title/header rows. */
export function countImportableRows(matrix: string[][]): number {
  return matrix.filter((row) => row.some((value) => String(value ?? "").trim().length > 0)).length;
}
