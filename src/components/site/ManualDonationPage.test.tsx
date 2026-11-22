import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import type { DocumentSlot } from "@/lib/documents/types";
import { ManualDonationPage } from "./ManualDonationPage";

const slots = (["zh-HK", "en"] as const).map(
  (language): DocumentSlot => ({
    id: `slot-${language}`,
    slotKey: "wedding_gift_return_plan",
    language,
    isPublished: true,
    document: {
      id: `wedding-${language}`,
      title: "Wedding gift return form",
      kind: "wedding_form",
      language,
      bucketName: "site-documents",
      objectPath: `wedding/${language}.pdf`,
      fileUrl: `/wedding/${language}.pdf`,
      mimeType: "application/pdf",
      byteSize: 512,
      checksumSha256: null,
      isPublished: true,
      sortOrder: 0,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    },
  }),
);

const paymentFacts = [
  "98641089",
  "8727588",
  "info@hkscda.com",
  "124-511320-838",
  "012-351-1-025023-2",
  "HK Saving Cat And Dog Association Limited",
  'href="https://qr.payme.hsbc.com.hk/2/576MK9nacE5bXghZiXijHZ"',
  'href="https://goo.gl/X2XsY1"',
  'href="https://hkscda.give.asia"',
  'href="https://w.alipay.hk/s04/NpIxcmR8KO"',
];

test.each([
  {
    language: "zh-HK",
    title: "捐助我們",
    receipts: "捐款收據",
    application: "申請退稅收據",
    issued: "查閱已發出的收據",
    issuedHref: "/supporter",
    googleRequirement: "網上表格須登入 Google 帳戶。",
    emailAlternative: "電郵申請收據",
    cutoff: "每月 25 日前",
    processing: "月尾處理",
    issuance: "下一個月中發出",
    alternate: "en",
  },
  {
    language: "en",
    title: "Donate",
    receipts: "Donation receipts",
    application: "Request a tax receipt",
    issued: "View issued receipts",
    issuedHref: "/supporter?lang=en",
    googleRequirement: "The online form requires a Google account.",
    emailAlternative: "Request a receipt by email",
    cutoff: "before the 25th of each month",
    processing: "at the end of that month",
    issuance: "in the middle of the following month",
    alternate: "zh-HK",
  },
] as const)("keeps approved donation and receipt details in $language", (expected) => {
  const markup = renderToStaticMarkup(
    <ManualDonationPage slots={slots} initialLanguage={expected.language} />,
  );

  expect(markup).toContain(`<main lang="${expected.language}"`);
  expect(markup).toContain(`>${expected.title}</h1>`);
  expect(markup).toContain('id="receipts"');
  expect(markup).toContain(`>${expected.receipts}</h2>`);
  expect(markup).toContain("HK$100");
  expect(markup).toContain("91/14493");
  expect(markup).toContain("ORG-00041");
  expect(markup).toContain(expected.cutoff);
  expect(markup).toContain(expected.processing);
  expect(markup).toContain(expected.issuance);
  expect(markup).toContain('href="https://forms.gle/XXGagMjsPmWVW2ou7"');
  expect(markup).toContain(expected.application);
  expect(markup).toContain(`>${expected.issued}</a>`);
  expect(markup).toContain(`href="${expected.issuedHref}"`);
  expect(markup).toContain(expected.googleRequirement);
  expect(markup).toContain('aria-describedby="receipt-form-requirement"');
  expect(markup).toContain(expected.emailAlternative);
  expect(markup).toContain('href="mailto:donation@hkscda.com"');
  expect(markup).toContain('aria-pressed="true"');
  for (const fact of paymentFacts) expect(markup).toContain(fact);

  const primaryWeddingForm = markup.indexOf(`href="/wedding/${expected.language}.pdf"`);
  const alternateWeddingForm = markup.indexOf(`href="/wedding/${expected.alternate}.pdf"`);
  expect(primaryWeddingForm).toBeGreaterThanOrEqual(0);
  expect(alternateWeddingForm).toBeGreaterThan(primaryWeddingForm);
});

test("defaults to Traditional Chinese when no language is specified", () => {
  const markup = renderToStaticMarkup(<ManualDonationPage slots={[]} />);
  expect(markup).toContain('<main lang="zh-HK"');
  expect(markup).toContain(">捐助我們</h1>");
});
