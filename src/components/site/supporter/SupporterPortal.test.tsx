import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SupporterRecordSummary } from "./SupporterPortal";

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
  expect(markup).toContain("Unsubscribed");
  expect(markup).not.toMatch(/\p{Script=Han}/u);
});
