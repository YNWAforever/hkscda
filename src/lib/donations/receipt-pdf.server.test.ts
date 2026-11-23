import { readFileSync } from "node:fs";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PDFName } from "pdf-lib";
import { expect, test } from "bun:test";

import { formatReceiptDate, generateReceiptPdf, wrapReceiptDonorText } from "./receipt-pdf.server";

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
  const originalFetch = globalThis.fetch;
  const originalSignatory = process.env.RECEIPT_SIGNATORY_NAME;
  try {
    process.env.RECEIPT_SIGNATORY_NAME = "陳先生";
    const assetFor = (url: string) => {
      if (url.includes("logo"))
        return readFileSync(new URL("../../assets/receipt/logo.jpg", import.meta.url));
      if (url.includes("seal"))
        return readFileSync(new URL("../../assets/receipt/seal.png", import.meta.url));
      return readFileSync(new URL("../../assets/fonts/NotoSansHK-Regular.ttf", import.meta.url));
    };
    globalThis.fetch = (async (input: RequestInfo | URL) =>
      new Response(new Uint8Array(assetFor(String(input))))) as unknown as typeof fetch;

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
    globalThis.fetch = originalFetch;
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
