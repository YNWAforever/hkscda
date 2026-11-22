/**
 * Workbook parsing for the Give Asia export, which arrives as a real BIFF `.xls`.
 * Kept behind the `.server.ts` suffix so the SheetJS bundle never reaches the client.
 */
import * as XLSX from "xlsx";

export function parseWorkbookMatrix(bytes: Uint8Array): string[][] {
  const workbook = XLSX.read(bytes, { type: "array", cellDates: false });
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) return [];
  const sheet = workbook.Sheets[firstSheet];
  if (!sheet) return [];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: false,
    defval: "",
    blankrows: false,
  });
  return rows.map((row) =>
    row.map((cell) => (cell === null || cell === undefined ? "" : String(cell))),
  );
}

/** True when the bytes are a ZIP container (xlsx) or an OLE2 compound file (xls). */
export function looksLikeWorkbook(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  const isOle2 =
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1;
  return isZip || isOle2;
}
