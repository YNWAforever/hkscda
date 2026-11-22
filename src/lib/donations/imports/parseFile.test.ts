import { describe, expect, test } from "bun:test";

import { parseDelimitedMatrix, detectDelimiter, decodeTextFile, sha256OfBytes } from "./parseFile";
import { looksLikeWorkbook, parseWorkbookMatrix } from "./parseWorkbook.server";

describe("donation import file parsing", () => {
  test("keeps commas inside quoted donor addresses", () => {
    const text = [
      "Donor name,Email address,Portal address",
      'Lo Yin Wing,lo@example.invalid,"15C Block 1, 2 Shaukeiwan Main Street East, HK"',
    ].join("\r\n");
    const matrix = parseDelimitedMatrix(text);
    expect(matrix[1]?.[2]).toBe("15C Block 1, 2 Shaukeiwan Main Street East, HK");
  });

  test("handles an escaped quote inside a field", () => {
    const matrix = parseDelimitedMatrix('a,b\n"say ""hi""",2');
    expect(matrix[1]).toEqual(['say "hi"', "2"]);
  });

  test("sniffs tab separated exports", () => {
    const text = "Time\tDonation\tCurrency\n2026-10-05\t100\tHKD";
    expect(detectDelimiter(text)).toBe("\t");
    expect(parseDelimitedMatrix(text)[1]).toEqual(["2026-10-05", "100", "HKD"]);
  });

  test("strips a UTF-8 BOM and falls back for single-byte text", () => {
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("hello")]);
    expect(decodeTextFile(withBom)).toBe("hello");
    expect(decodeTextFile(new Uint8Array([0xe9, 0x63, 0x6f]))).toBe("éco");
  });

  test("hashes the exact bytes so the same file cannot be imported twice", () => {
    const bytes = new TextEncoder().encode("same text");
    expect(sha256OfBytes(bytes)).toBe(sha256OfBytes(bytes));
    expect(sha256OfBytes(bytes)).toHaveLength(64);
    expect(sha256OfBytes(new TextEncoder().encode("other text"))).not.toBe(sha256OfBytes(bytes));
  });

  test("round-trips a workbook and recognises both container formats", async () => {
    const XLSX = await import("xlsx");
    const sheet = XLSX.utils.aoa_to_sheet([
      ["Time (in UTC)", "Donation", "Currency", "ID", "Donor Name", "Donor Email"],
      ["2026-10-05 15:51:01", "100.00", "HKD", "recur/1/A", "測試捐款人", "donor@example.invalid"],
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, "Report");
    const bytes = new Uint8Array(
      XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer,
    );

    expect(looksLikeWorkbook(bytes)).toBe(true);
    const matrix = parseWorkbookMatrix(bytes);
    expect(matrix[0]?.[0]).toBe("Time (in UTC)");
    expect(matrix[1]?.[4]).toBe("測試捐款人");
  });

  test("does not mistake text files for workbooks", () => {
    expect(looksLikeWorkbook(new TextEncoder().encode("a,b,c"))).toBe(false);
  });
});
