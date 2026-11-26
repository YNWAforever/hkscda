import type { PDFFont, PDFImage, PDFPage, RGB } from "pdf-lib";

import { getReceiptConfig } from "./config.server";
import { loadReceiptFont, loadReceiptSubsetFont } from "./receiptFont.server";
import { subsetCoversAll } from "./receiptFontCoverage.server";
import { loadReceiptLogo, loadReceiptSeal } from "./receiptArtwork.server";

type ReceiptPdfInput = {
  receiptNo: string;
  donorName: string;
  amountCents: number;
  issuedAt: string;
  /** The date the gift was received; printed when the caller knows it (imported gifts). */
  donationDate?: string;
  /** Donor-facing purpose, e.g. the campaign named in an external export. */
  purposeLabel?: string;
  /** Donor address as supplied by the platform, printed under the donor name. */
  donorAddress?: string;
  /** Stored donation purpose, used when no donor-facing label is known. */
  purpose?: string;
};

const PURPOSE_LABELS: Record<string, string> = {
  general: "General Donation",
  medical: "Medical Fund",
  sponsor: "Sponsorship",
};

/**
 * Fixed wording of the printed receipt. The association approved this copy verbatim
 * (see `docs/evidence/...`), so it lives here rather than in environment config; only
 * the charity name, file number and signatory come from configuration.
 */
const RECEIPT_TEXT = {
  organisation: "HK SAVING CAT AND DOG ASSOCIATION LIMITED",
  addressLines: [
    "Workshop C, 17/F, Superluck Industrial Centre(Phase 2),",
    "No. 57 Sha Tsui Road, Tsuen Wan, N.T.",
  ],
  licence: "漁農署豁免持有動物零售商牌照：ORG-00041",
  paragraph:
    "香港拯救貓狗協會 HKSCDA 致力為流浪貓狗提供糧食、醫療、絕育及領養等服務。拯救流浪街頭的貓狗，接收被遺棄的小動物，並為牠們尋找一個永遠的家。支援領養等於拯救生命",
  taxNote:
    "可保留此收據申請扣稅，須符合稅務局規定。 Keep this receipt for tax claims subject to IRD rules.",
  labels: {
    receiptNo: "Receipt No.:",
    date: "Date:",
    donor: "Name of Donor:",
    donationDate: "Date of Donation:",
    purposes: "Donation Purposes:",
    amount: "Donation Amount (HK$):",
    signature: "For HK SAVING CAT AND DOG ASSOCIATION LIMITED",
  },
} as const;

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 72;
const RIGHT_EDGE = PAGE_WIDTH - MARGIN;

export function wrapReceiptDonorText(name: string, font: PDFFont, maxWidth: number): string[] {
  return wrapReceiptText("Donor: " + name.replace(/\s+/gu, " ").trim(), font, 12, maxWidth);
}

/** Greedy wrap by character so a CJK purpose or a long address never overflows the page. */
export function wrapReceiptText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const character of text.replace(/\s+/gu, " ").trim()) {
    if (line && font.widthOfTextAtSize(line + character, size) > maxWidth) {
      lines.push(line);
      line = character;
    } else {
      line += character;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * The donor line has room for two lines at the field's 10pt, or three in a smaller size,
 * before it would run into "Date of Donation". Only the first line used to be drawn, so a
 * long name (a company, a couple, a 30-character Chinese name) was silently cut short on a
 * tax receipt. The largest size that fits wins; a name too long even at 6pt keeps three
 * lines and ends with an ellipsis rather than overprinting the next field.
 */
const DONOR_NAME_FITS = [
  { size: 10, maxLines: 2 },
  { size: 9, maxLines: 2 },
  { size: 8, maxLines: 2 },
  { size: 7, maxLines: 3 },
  { size: 6, maxLines: 3 },
] as const;

export function fitReceiptDonorName(
  name: string,
  font: PDFFont,
  maxWidth: number,
): { size: number; lineGap: number; lines: string[] } {
  for (const { size, maxLines } of DONOR_NAME_FITS) {
    const lines = wrapReceiptText(name, font, size, maxWidth);
    if (lines.length <= maxLines) return { size, lineGap: size + 1.5, lines };
  }
  const { size, maxLines } = DONOR_NAME_FITS[DONOR_NAME_FITS.length - 1];
  const lines = wrapReceiptText(name, font, size, maxWidth).slice(0, maxLines);
  let last = lines[maxLines - 1] ?? "";
  while (last && font.widthOfTextAtSize(last + "…", size) > maxWidth) last = last.slice(0, -1);
  lines[maxLines - 1] = last + "…";
  return { size, lineGap: size + 1.5, lines };
}

const hongKongDateFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Hong_Kong",
  day: "numeric",
  month: "numeric",
  year: "numeric",
});

export function formatReceiptDate(issuedAt: string): string {
  const parts = hongKongDateFormatter.formatToParts(new Date(issuedAt));
  const part = (type: "day" | "month" | "year") =>
    Number(parts.find((entry) => entry.type === type)?.value);
  return `${part("day")}/${part("month")}/${part("year")}`;
}

const hongKongLongDateFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Hong_Kong",
  day: "2-digit",
  month: "short",
  year: "numeric",
});

/** The printed receipt dates its fields the way the association always has: 08-Oct-2026. */
export function formatReceiptLongDate(value: string): string {
  return hongKongLongDateFormatter.format(new Date(value)).replace(/ /gu, "-");
}

export function formatReceiptAmount(amountCents: number): string {
  return (amountCents / 100).toFixed(2);
}

function drawCentered(
  page: PDFPage,
  text: string,
  options: { y: number; size: number; font: PDFFont; color: RGB },
) {
  const width = options.font.widthOfTextAtSize(text, options.size);
  page.drawText(text, {
    x: (PAGE_WIDTH - width) / 2,
    y: options.y,
    size: options.size,
    font: options.font,
    color: options.color,
  });
}

function drawRightAligned(
  page: PDFPage,
  text: string,
  options: { y: number; size: number; font: PDFFont; color: RGB },
) {
  const width = options.font.widthOfTextAtSize(text, options.size);
  page.drawText(text, {
    x: RIGHT_EDGE - width,
    y: options.y,
    size: options.size,
    font: options.font,
    color: options.color,
  });
}

function drawField(
  page: PDFPage,
  label: string,
  value: string,
  options: {
    y: number;
    labelFont: PDFFont;
    valueFont: PDFFont;
    color: RGB;
    ruleEnd?: number;
  },
) {
  page.drawText(label, {
    x: MARGIN,
    y: options.y,
    size: 10,
    font: options.labelFont,
    color: options.color,
  });
  page.drawText(value, {
    x: 214,
    y: options.y,
    size: 10,
    font: options.valueFont,
    color: options.color,
  });
  page.drawLine({
    start: { x: 210, y: options.y - 3 },
    end: { x: options.ruleEnd ?? 470, y: options.y - 3 },
    thickness: 0.8,
    color: options.color,
  });
}

export async function generateReceiptPdf(input: ReceiptPdfInput) {
  const config = getReceiptConfig();
  const [{ default: fontkit }, { PDFDocument, StandardFonts, rgb }] = await Promise.all([
    import("@pdf-lib/fontkit"),
    import("pdf-lib"),
  ]);
  const [fullFontBytes, subsetFontBytes, logoBytes, sealBytes] = await Promise.all([
    loadReceiptFont(),
    loadReceiptSubsetFont(),
    loadReceiptLogo(),
    loadReceiptSeal(),
  ]);

  const purposeText = (
    input.purposeLabel ??
    (input.purpose ? PURPOSE_LABELS[input.purpose] : undefined) ??
    ""
  ).trim();
  const cjkText = [
    input.donorName,
    purposeText,
    RECEIPT_TEXT.licence,
    RECEIPT_TEXT.paragraph,
    RECEIPT_TEXT.taxNote,
    config.signatoryName,
  ].join("");
  // The pre-subset face keeps ordinary receipts small; anything outside it needs the full face.
  const fontBytes = (await subsetCoversAll(subsetFontBytes, cjkText))
    ? subsetFontBytes
    : fullFontBytes;

  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  // This CJK font loses glyphs when pdf-lib/fontkit embeds it as a subset.
  const font = await pdf.embedFont(fontBytes, { subset: false });
  const latin = await pdf.embedFont(StandardFonts.TimesRoman);
  const latinBold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const latinSans = await pdf.embedFont(StandardFonts.Helvetica);
  const logo: PDFImage = await pdf.embedJpg(logoBytes);
  const seal: PDFImage = await pdf.embedPng(sealBytes);

  const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  const black = rgb(0.08, 0.08, 0.08);
  const ink = rgb(0.1, 0.12, 0.16);

  // Letterhead
  const logoWidth = 46;
  page.drawImage(logo, {
    x: (PAGE_WIDTH - logoWidth) / 2,
    y: 757,
    width: logoWidth,
    height: logo.width ? logoWidth * (logo.height / logo.width) : logoWidth,
  });
  drawCentered(page, RECEIPT_TEXT.organisation, {
    y: 741,
    size: 11.5,
    font: latinBold,
    color: black,
  });
  RECEIPT_TEXT.addressLines.forEach((line, index) => {
    drawCentered(page, line, { y: 729 - index * 10.5, size: 8.5, font: latinSans, color: black });
  });
  drawCentered(page, `IR File No: ${config.fileNo}`, {
    y: 703,
    size: 8.5,
    font: latinSans,
    color: black,
  });
  drawCentered(page, RECEIPT_TEXT.licence, { y: 689, size: 8.5, font, color: black });

  // Title with the ruled underline the printed pad uses.
  const title = "DONATION RECEIPT";
  drawCentered(page, title, { y: 655, size: 14, font: latinBold, color: black });
  const titleWidth = latinBold.widthOfTextAtSize(title, 14);
  page.drawLine({
    start: { x: (PAGE_WIDTH - titleWidth) / 2, y: 651 },
    end: { x: (PAGE_WIDTH + titleWidth) / 2, y: 651 },
    thickness: 1.1,
    color: black,
  });

  // Donor and donation identity, each on its own ruled line.
  drawField(page, RECEIPT_TEXT.labels.receiptNo, input.receiptNo, {
    y: 630,
    labelFont: latinBold,
    valueFont: latin,
    color: black,
  });
  drawField(page, RECEIPT_TEXT.labels.date, formatReceiptLongDate(input.issuedAt), {
    y: 580,
    labelFont: latinBold,
    valueFont: latin,
    color: black,
  });
  const donor = fitReceiptDonorName(input.donorName, font, 250);
  page.drawText(RECEIPT_TEXT.labels.donor, {
    x: MARGIN,
    y: 548,
    size: 10,
    font: latinBold,
    color: black,
  });
  donor.lines.forEach((line, index) => {
    page.drawText(line, {
      x: 214,
      y: 548 - index * donor.lineGap,
      size: donor.size,
      font,
      color: black,
    });
  });
  const donorRuleY = 548 - (donor.lines.length - 1) * donor.lineGap - 3;
  page.drawLine({
    start: { x: 210, y: donorRuleY },
    end: { x: 470, y: donorRuleY },
    thickness: 0.8,
    color: black,
  });
  const donationDate = input.donationDate ?? input.issuedAt;
  drawField(page, RECEIPT_TEXT.labels.donationDate, formatReceiptLongDate(donationDate), {
    y: 516,
    labelFont: latinBold,
    valueFont: latin,
    color: black,
  });

  // Keep long purposes inside the left column, clear of the amount on the right.
  page.drawText(RECEIPT_TEXT.labels.purposes, {
    x: MARGIN,
    y: 486,
    size: 10,
    font: latinBold,
    color: black,
  });
  const amountColumnLeft = RIGHT_EDGE - latinBold.widthOfTextAtSize(RECEIPT_TEXT.labels.amount, 10);
  const purposeWidth = amountColumnLeft - MARGIN - 18;
  wrapReceiptText(purposeText, font, 10, purposeWidth)
    .slice(0, 8)
    .forEach((line, index) => {
      page.drawText(line, { x: MARGIN, y: 452 - index * 12, size: 10, font, color: ink });
    });
  drawRightAligned(page, RECEIPT_TEXT.labels.amount, {
    y: 486,
    size: 10,
    font: latinBold,
    color: black,
  });
  drawRightAligned(page, formatReceiptAmount(input.amountCents), {
    y: 430,
    size: 11,
    font: latin,
    color: ink,
  });

  // The total the donor keeps: right aligned above its rule.
  drawRightAligned(page, formatReceiptAmount(input.amountCents), {
    y: 283,
    size: 11,
    font: latin,
    color: ink,
  });
  page.drawLine({
    start: { x: 336, y: 277 },
    end: { x: RIGHT_EDGE, y: 277 },
    thickness: 0.9,
    color: black,
  });

  // Seal, signature block, fixed footer copy.
  const sealWidth = 84;
  page.drawImage(seal, {
    x: MARGIN,
    y: 166,
    width: sealWidth,
    height: seal.width ? sealWidth * (seal.height / seal.width) : sealWidth,
  });
  page.drawLine({
    start: { x: MARGIN, y: 158 },
    end: { x: 246, y: 158 },
    thickness: 0.8,
    color: black,
  });
  // A Chinese signatory cannot be drawn with a WinAnsi font, so fall back to the CJK face.
  const signatoryFont = [...config.signatoryName].every(
    (character) => character.charCodeAt(0) < 128,
  )
    ? latin
    : font;
  page.drawText(config.signatoryName, {
    x: MARGIN,
    y: 144,
    size: 10,
    font: signatoryFont,
    color: black,
  });
  page.drawText(RECEIPT_TEXT.labels.signature, {
    x: MARGIN,
    y: 131,
    size: 8,
    font: latinSans,
    color: black,
  });

  const paragraphLines = wrapReceiptText(RECEIPT_TEXT.paragraph, font, 10, RIGHT_EDGE - MARGIN);
  paragraphLines.forEach((line, index) => {
    page.drawText(line, { x: MARGIN, y: 110 - index * 13, size: 10, font, color: ink });
  });
  page.drawText(RECEIPT_TEXT.taxNote, { x: MARGIN, y: 40, size: 9.5, font, color: ink });

  return pdf.save();
}
