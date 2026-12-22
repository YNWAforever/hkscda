import { describe, expect, test } from "bun:test";

import { parseDelimitedMatrix, detectDelimiter, decodeTextFile, sha256OfBytes } from "./parseFile";
import { looksLikeWorkbook, parseWorkbookMatrix } from "./parseWorkbook.server";
import { parseImportFile } from "./previewService.server";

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

  for (const bookType of ["xls", "xlsx"] as const) {
    test(`imports Give Asia .${bookType} with formatted amounts and Chinese names`, async () => {
      const XLSX = await import("xlsx");
      const sheet = XLSX.utils.aoa_to_sheet([
        ["Tax deduction detail"],
        ["Time (in UTC)", "Donation", "Currency", "ID", "Donor Name", "Donor Email"],
        ["2026-10-05 15:51:01", 100.5, "HKD", "recur/1/A", "測試捐款人", "donor@example.invalid"],
      ]);
      sheet.B3.z = "0.00";
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, sheet, "Report");
      const bytes = new Uint8Array(
        XLSX.write(workbook, { type: "array", bookType }) as ArrayBuffer,
      );

      expect(looksLikeWorkbook(bytes)).toBe(true);
      expect(parseWorkbookMatrix(bytes)[2]?.[1]).toBe("100.50");
      const { rows } = parseImportFile({ bytes, platform: "give_asia" });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        donorName: "測試捐款人",
        donorEmail: "donor@example.invalid",
        amountCents: 10050,
        currency: "HKD",
        providerRef: "recur/1/A",
        donationAt: "2026-10-05T15:51:01.000Z",
        errors: [],
      });
    });
  }

  test("does not mistake text files for workbooks", () => {
    expect(looksLikeWorkbook(new TextEncoder().encode("a,b,c"))).toBe(false);
  });
});
