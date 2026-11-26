import { readFileSync } from "node:fs";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PDFName } from "pdf-lib";
import { expect, test } from "bun:test";

import {
  fitReceiptDonorName,
  formatReceiptDate,
  generateReceiptPdf,
  wrapReceiptDonorText,
} from "./receipt-pdf.server";

test("receipt donor lines fit the printable page width without losing a long Chinese name", async () => {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(
    readFileSync(new URL("../../assets/fonts/NotoSansHK-Regular.ttf", import.meta.url)),
    { subset: false },
  );
  const name = "王".repeat(120);
  const maxWidth = 595.28 - 144;
  const lines = wrapReceiptDonorText(name, font, maxWidth);

  expect(lines.length).toBeGreaterThan(1);
  expect(lines.join("")).toBe("Donor: " + name);
  expect(lines.every((line) => font.widthOfTextAtSize(line, 12) <= maxWidth)).toBe(true);
});

test("generates a one-page receipt with Chinese donor and signatory names", async () => {
  const originalSignatory = process.env.RECEIPT_SIGNATORY_NAME;
  try {
    process.env.RECEIPT_SIGNATORY_NAME = "陳先生";
    const bytes = await generateReceiptPdf({
      receiptNo: "R-2026-001",
      donorName: "王".repeat(120),
      amountCents: 30000,
      issuedAt: "2026-09-26T00:00:00.000Z",
    });
    expect(bytes.byteLength).toBeLessThanOrEqual(5 * 1024 * 1024);
    const receipt = await PDFDocument.load(bytes);
    expect(receipt.getPageCount()).toBe(1);
    expect(receipt.getPage(0).getWidth()).toBeCloseTo(595.28, 2);
    expect(receipt.getPage(0).getHeight()).toBeCloseTo(841.89, 2);
    // The printed receipt carries the association logo and its company seal.
    const xObjects = receipt
      .getPage(0)
      .node.Resources()
      ?.lookup(PDFName.of("XObject")) as unknown as {
      entries?: () => Iterable<[unknown, unknown]>;
    };
    const imageCount = xObjects?.entries ? [...xObjects.entries()].length : 0;
    expect(imageCount).toBe(2);
  } finally {
    if (originalSignatory === undefined) delete process.env.RECEIPT_SIGNATORY_NAME;
    else process.env.RECEIPT_SIGNATORY_NAME = originalSignatory;
  }
});

test("receipt date is the Hong Kong calendar date across midnight and year end", () => {
  expect(formatReceiptDate("2026-09-26T16:30:00Z")).toBe("27/9/2026");
  expect(formatReceiptDate("2026-12-31T16:30:00Z")).toBe("1/1/2027");
  expect(formatReceiptDate("2026-09-26T15:59:59Z")).toBe("26/9/2026");
});

test("wraps a supported uncommon Han glyph and a long mixed-script donor name", async () => {
  const bytes = readFileSync(new URL("../../assets/fonts/NotoSansHK-Regular.ttf", import.meta.url));
  const face = fontkit.create(bytes);
  expect(face.hasGlyphForCodePoint("龘".codePointAt(0)!)).toBe(true);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(bytes, { subset: false });
  const name = "龘" + "王".repeat(80) + " Ada Chan";
  const lines = wrapReceiptDonorText(name, font, 595.28 - 144);
  expect(lines.length).toBeGreaterThan(1);
  expect(lines.join("")).toBe("Donor: " + name);
  expect(lines.every((line) => font.widthOfTextAtSize(line, 12) <= 595.28 - 144)).toBe(true);
});

test("a long donor name is printed whole, in up to three lines that clear the next field", async () => {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(
    readFileSync(new URL("../../assets/fonts/NotoSansHK-Regular.ttf", import.meta.url)),
    { subset: false },
  );
  // Only the first wrapped line used to be drawn: everything past ~25 Chinese characters,
  // or a long English organisation name, was missing from the receipt.
  for (const name of [
    "陳大文",
    "Hong Kong Society for the Prevention of Cruelty to Animals (Kowloon Branch) Limited",
    "王".repeat(120),
  ]) {
    const fit = fitReceiptDonorName(name, font, 250);
    expect(fit.lines.join("")).toBe(name.replace(/\s+/gu, " "));
    expect(fit.lines.length).toBeLessThanOrEqual(3);
    expect(fit.lines.every((line) => font.widthOfTextAtSize(line, fit.size) <= 250)).toBe(true);
    // The last line's rule stays above the "Date of Donation" field at y=516.
    expect(548 - (fit.lines.length - 1) * fit.lineGap - 3).toBeGreaterThan(516 + 7);
  }
  expect(fitReceiptDonorName("陳大文", font, 250)).toMatchObject({ size: 10, lines: ["陳大文"] });

  const tooLong = fitReceiptDonorName("王".repeat(400), font, 250);
  expect(tooLong.lines).toHaveLength(3);
  expect(tooLong.lines[2]?.endsWith("…")).toBe(true);
  expect(tooLong.lines.every((line) => font.widthOfTextAtSize(line, tooLong.size) <= 250)).toBe(
    true,
  );
});
