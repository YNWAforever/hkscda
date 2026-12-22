import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SupporterRecordSummary } from "./SupporterPortal";
import type { PortalRecords } from "../../../lib/supporters/portal.server";

const createdAt = "2026-12-31T16:30:00Z";
const records: PortalRecords = {
  adoption: [{ id: "a", createdAt, updatedAt: createdAt }],
  sponsorship: [
    { id: "s", createdAt, amountCents: 50000, status: "needs_followup" },
    { id: "p", createdAt, amountCents: 30000, status: "pending_payment" },
  ],
  donations: [
    { id: "d", createdAt, amountCents: 10000, status: "succeeded" },
    { id: "unrecognized", createdAt, amountCents: 5000, status: "new_internal_state" },
  ],
  receipts: [],
  marketingEmail: "opt_in",
};

for (const language of ["zh-HK", "en"] as const) {
  test(`supporter records use Hong Kong dates and public ${language} status labels`, () => {
    const markup = renderToStaticMarkup(
      <SupporterRecordSummary
        records={records}
        onReceipt={() => {}}
        onPreference={() => {}}
        preferenceSaving={false}
        language={language}
      />,
    );
    expect(markup).toContain("2027");
    expect(markup).not.toContain("2026");
    expect(markup).toContain(language === "en" ? "Follow-up needed" : "需要跟進");
    expect(markup).toContain(language === "en" ? "Awaiting payment" : "等待付款");
    expect(markup).toContain(language === "en" ? "Payment received" : "已收到捐款");
    expect(markup).toContain(language === "en" ? "Status unavailable" : "暫未能顯示狀態");
    expect(markup).not.toMatch(/needs_followup|pending_payment|new_internal_state|succeeded/);
  });
}

test("verified supporter has clear empty and staff-assistance states", () => {
  const markup = renderToStaticMarkup(
    <SupporterRecordSummary
      records={{
        adoption: [],
        sponsorship: [],
        donations: [],
        receipts: [],
        marketingEmail: null,
      }}
      onReceipt={() => {}}
      onPreference={() => {}}
      preferenceSaving={false}
    />,
  );
  expect(markup).toContain("未找到");
  expect(markup).toContain("職員");
  expect(markup).toContain("交易");
  expect(markup).toContain("同意接收推廣電郵");
  expect(markup).toContain("停止接收推廣電郵");
});

test("verified English visitors can recognize and download an issued receipt", () => {
  const markup = renderToStaticMarkup(
    <SupporterRecordSummary
      records={{
        adoption: [],
        sponsorship: [],
        donations: [],
        receipts: [
          {
            id: "receipt-id",
            receiptNo: "2026-0001",
            issuedAt: "2026-11-01T00:00:00Z",
            totalAmountCents: 10000,
            downloadable: true,
          },
          {
            id: "pending-receipt-id",
            receiptNo: "2026-0002",
            issuedAt: "2026-11-01T00:00:00Z",
            totalAmountCents: 10000,
            downloadable: false,
          },
        ],
        marketingEmail: "opt_out",
      }}
      onReceipt={() => {}}
      onPreference={() => {}}
      preferenceSaving={false}
      language="en"
    />,
  );
  expect(markup).toContain("Donations and receipts");
  expect(markup).toContain("Receipt 2026-0001");
  expect(markup).toContain("Download receipt");
  expect(markup).toContain("The PDF is being prepared");
  expect(markup).not.toContain("There are no donation records to display.");
  expect(markup).toContain("Unsubscribed");
  expect(markup).not.toMatch(/\p{Script=Han}/u);
});
