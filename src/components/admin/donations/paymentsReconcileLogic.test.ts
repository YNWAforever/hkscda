import { describe, expect, test } from "bun:test";

import {
  adminPaymentSearchSchema,
  applyPaymentFilters,
  buildPaymentExportSearchParams,
  buildPaymentSearchParams,
  canIssueReceipt,
  canPublishReceipt,
  canReconcile,
  canVoidReceipt,
  findIssuedReceipt,
  paymentActionNeedsRefresh,
  paymentCreatedRangeBounds,
  paymentPurposeText,
  paymentStatusPill,
  receiptPill,
  summarizePayments,
  type AdminPaymentRow,
  type AdminReceiptRow,
} from "./paymentsReconcileLogic";
import { paymentsCopy } from "./copy";

// The Chinese half is what the screen always showed; the pills and labels read their text from it.
const zh = paymentsCopy.zh;
const en = paymentsCopy.en;

function payment(overrides: Partial<AdminPaymentRow> = {}): AdminPaymentRow {
  return {
    id: "pay-1",
    provider: "fps",
    provider_ref: "HKSCDA-ABC123",
    amount_cents: 50000,
    status: "pending",
    received_at: null,
    bank_reference: null,
    created_at: "2026-06-30T00:00:00.000Z",
    donation: {
      id: "don-1",
      purpose: "general",
      custom_purpose: null,
      receipt_requested: true,
      status: "pending",
      supporter: {
        id: "sup-1",
        name: "陳大文",
        email: "tai.man@example.com",
        phone: null,
        language: "zh-HK",
      },
    },
    ...overrides,
  };
}

const issuedReceipt: AdminReceiptRow = {
  id: "rcpt-1",
  receipt_no: "HKSCDA-2026-000001",
  donation_ids: ["don-1"],
  status: "issued",
  published_at: "2026-10-01T00:00:00Z",
};

describe("paymentActionNeedsRefresh (BUG-28)", () => {
  test("a 409 means the row is stale and must be refetched", () => {
    const conflict = Object.assign(new Error("This payment was already reconciled"), {
      status: 409,
    });
    expect(paymentActionNeedsRefresh(conflict)).toBe(true);
  });

  test("a validation refusal or a network failure leaves the row as it is", () => {
    const ineligible = Object.assign(new Error("Donation is not eligible for an IRD receipt"), {
      status: 422,
    });
    expect(paymentActionNeedsRefresh(ineligible)).toBe(false);
    expect(paymentActionNeedsRefresh(new Error("Request failed"))).toBe(false);
    expect(paymentActionNeedsRefresh({ status: 409 })).toBe(false);
    expect(paymentActionNeedsRefresh(null)).toBe(false);
  });
});

describe("paymentStatusPill", () => {
  test("maps every payment status to a tone + label", () => {
    expect(paymentStatusPill("pending", zh)).toEqual({ tone: "warning", label: "待確認" });
    expect(paymentStatusPill("succeeded", zh)).toEqual({ tone: "success", label: "已確認" });
    expect(paymentStatusPill("failed", zh)).toEqual({ tone: "danger", label: "失敗" });
    expect(paymentStatusPill("refunded", zh)).toEqual({ tone: "neutral", label: "已退款" });
  });

  test("writes the label in English with the same tone", () => {
    expect(paymentStatusPill("pending", en)).toEqual({ tone: "warning", label: "Pending" });
    expect(paymentStatusPill("succeeded", en)).toEqual({ tone: "success", label: "Confirmed" });
    expect(paymentStatusPill("failed", en)).toEqual({ tone: "danger", label: "Failed" });
    expect(paymentStatusPill("refunded", en)).toEqual({ tone: "neutral", label: "Refunded" });
  });
});

describe("paymentPurposeText", () => {
  test("shows the staff-only purpose note when present", () => {
    expect(paymentPurposeText(payment().donation, zh)).toBe("一般捐款");
    expect(paymentPurposeText({ ...payment().donation, custom_purpose: "婚宴回禮" }, zh)).toBe(
      "一般捐款 · 其他用途：婚宴回禮",
    );
  });

  test("English names the purpose and keeps the note as staff typed it", () => {
    expect(paymentPurposeText(payment().donation, en)).toBe("General");
    expect(paymentPurposeText({ ...payment().donation, custom_purpose: "婚宴回禮" }, en)).toBe(
      "General · Other purpose: 婚宴回禮",
    );
  });
});

describe("receiptPill", () => {
  test("issued receipt shows its number", () => {
    const pill = receiptPill(
      payment({ status: "succeeded", donation: { ...payment().donation, status: "succeeded" } }),
      [issuedReceipt],
      zh,
    );
    expect(pill).toEqual({ tone: "success", label: "已發 HKSCDA-2026-000001" });
  });

  test("succeeded + requested + none issued shows awaiting", () => {
    const pill = receiptPill(
      payment({ status: "succeeded", donation: { ...payment().donation, status: "succeeded" } }),
      [],
      zh,
    );
    expect(pill).toEqual({ tone: "warning", label: "待發收條" });
  });

  test("void receipt shows voided", () => {
    const pill = receiptPill(
      payment({ status: "succeeded" }),
      [{ ...issuedReceipt, status: "void" }],
      zh,
    );
    expect(pill).toEqual({ tone: "neutral", label: "已作廢" });
  });

  test("receipt not requested shows nothing", () => {
    const pill = receiptPill(
      payment({ donation: { ...payment().donation, receipt_requested: false } }),
      [],
      zh,
    );
    expect(pill).toBeNull();
  });

  test("English writes each receipt state", () => {
    const succeeded = payment({
      status: "succeeded",
      donation: { ...payment().donation, status: "succeeded" },
    });
    expect(receiptPill(succeeded, [issuedReceipt], en)).toEqual({
      tone: "success",
      label: "Issued HKSCDA-2026-000001",
    });
    expect(receiptPill(succeeded, [], en)).toEqual({ tone: "warning", label: "Receipt to issue" });
    // A voided receipt shows once nothing is left to issue, as in the Chinese test above.
    expect(
      receiptPill(payment({ status: "succeeded" }), [{ ...issuedReceipt, status: "void" }], en),
    ).toEqual({
      tone: "neutral",
      label: "Voided",
    });
  });
});

describe("findIssuedReceipt", () => {
  test("matches by donation id inside donation_ids", () => {
    expect(findIssuedReceipt("don-1", [issuedReceipt])).toBe(issuedReceipt);
    expect(findIssuedReceipt("don-9", [issuedReceipt])).toBeUndefined();
  });
});

describe("action predicates", () => {
  test("canReconcile only for pending manual providers", () => {
    expect(canReconcile(payment({ provider: "fps", status: "pending" }))).toBe(true);
    expect(canReconcile(payment({ provider: "payme", status: "pending" }))).toBe(true);
    expect(canReconcile(payment({ provider: "manual", status: "pending" }))).toBe(true);
    expect(canReconcile(payment({ provider: "stripe", status: "pending" }))).toBe(false);
    expect(canReconcile(payment({ provider: "fps", status: "succeeded" }))).toBe(false);
  });

  test("treasurer actions are hidden for staff users", () => {
    const pendingManual = payment({ provider: "fps", status: "pending" });
    const succeeded = payment({
      status: "succeeded",
      donation: { ...payment().donation, status: "succeeded", receipt_requested: true },
    });

    expect(canReconcile(pendingManual, "staff")).toBe(false);
    expect(canReconcile(pendingManual, "treasurer")).toBe(true);
    expect(canIssueReceipt(succeeded, [], "staff")).toBe(false);
    expect(canIssueReceipt(succeeded, [], "admin")).toBe(true);
    expect(canVoidReceipt(succeeded, [issuedReceipt], "staff")).toBe(false);
    expect(canVoidReceipt(succeeded, [issuedReceipt], "treasurer")).toBe(true);
  });

  test("canIssueReceipt requires succeeded + requested + no issued receipt", () => {
    const succeeded = payment({
      status: "succeeded",
      donation: { ...payment().donation, status: "succeeded", receipt_requested: true },
    });
    expect(canIssueReceipt(succeeded, [])).toBe(true);
    expect(canIssueReceipt(succeeded, [issuedReceipt])).toBe(false);
    expect(
      canIssueReceipt(
        payment({
          status: "succeeded",
          donation: { ...payment().donation, status: "succeeded", receipt_requested: false },
        }),
        [],
      ),
    ).toBe(false);
    expect(canIssueReceipt(payment({ status: "pending" }), [])).toBe(false);
  });

  test("canIssueReceipt offers the action for positive amounts below HK$100", () => {
    const succeeded = payment().donation;
    // A HK$50 gift that asked for a receipt: the action is available.
    const small = payment({
      status: "succeeded",
      amount_cents: 5000,
      refunded_cents: 0,
      donation: { ...succeeded, status: "succeeded", receipt_requested: true },
    });
    // A HK$200 gift partly refunded down to HK$50 net.
    const refundedBelow = payment({
      id: "pay-2",
      status: "succeeded",
      amount_cents: 20000,
      refunded_cents: 15000,
      donation: { ...succeeded, id: "don-2", status: "succeeded", receipt_requested: true },
    });
    expect(canIssueReceipt(small, [], "treasurer")).toBe(true);
    expect(canIssueReceipt(refundedBelow, [], "treasurer")).toBe(true);
    expect(canIssueReceipt({ ...small, refunded_cents: 5000 }, [], "treasurer")).toBe(false);
  });

  test("canVoidReceipt requires an issued receipt", () => {
    expect(canVoidReceipt(payment(), [issuedReceipt])).toBe(true);
    expect(canVoidReceipt(payment(), [{ ...issuedReceipt, status: "void" }])).toBe(false);
    expect(canVoidReceipt(payment(), [])).toBe(false);
  });
});

describe("applyPaymentFilters", () => {
  const rows = [
    payment({ id: "a", status: "pending", provider: "fps" }),
    payment({ id: "b", status: "succeeded", provider: "stripe", bank_reference: "REF-9" }),
    payment({
      id: "c",
      status: "refunded",
      provider: "paypal",
      donation: {
        ...payment().donation,
        supporter: { ...payment().donation.supporter, name: "Mary", email: "mary@x.io" },
      },
    }),
  ];

  test("filters by status", () => {
    expect(
      applyPaymentFilters(rows, { status: "pending", provider: "all", search: "" }).map(
        (r) => r.id,
      ),
    ).toEqual(["a"]);
  });

  test("filters by provider", () => {
    expect(
      applyPaymentFilters(rows, { status: "all", provider: "paypal", search: "" }).map((r) => r.id),
    ).toEqual(["c"]);
  });

  test("search matches name, email, provider_ref and bank_reference, case-insensitive", () => {
    expect(
      applyPaymentFilters(rows, { status: "all", provider: "all", search: "mary" }).map(
        (r) => r.id,
      ),
    ).toEqual(["c"]);
    expect(
      applyPaymentFilters(rows, { status: "all", provider: "all", search: "ref-9" }).map(
        (r) => r.id,
      ),
    ).toEqual(["b"]);
    expect(
      applyPaymentFilters(rows, { status: "all", provider: "all", search: "陳" }).map((r) => r.id),
    ).toEqual(["a", "b"]);
  });
});

describe("summarizePayments", () => {
  test("counts awaiting actions and totals confirmed amounts", () => {
    const rows = [
      payment({ id: "a", status: "pending", provider: "fps" }),
      payment({
        id: "b",
        status: "succeeded",
        amount_cents: 20000,
        donation: { ...payment().donation, status: "succeeded", receipt_requested: true },
      }),
      payment({
        id: "c",
        status: "succeeded",
        amount_cents: 30000,
        donation: { ...payment().donation, status: "succeeded", receipt_requested: false },
      }),
    ];
    expect(summarizePayments(rows, [])).toEqual({
      awaitingReconcile: 1,
      awaitingReceipt: 1,
      confirmedAmountCents: 50000,
    });
  });

  test("retained amounts below HK$100 count as awaiting a requested receipt", () => {
    const rows = [
      payment({
        id: "small",
        status: "succeeded",
        amount_cents: 5000,
        donation: { ...payment().donation, id: "don-small", status: "succeeded" },
      }),
      payment({
        id: "refunded-below",
        status: "succeeded",
        amount_cents: 20000,
        refunded_cents: 15000,
        donation: { ...payment().donation, id: "don-refunded", status: "succeeded" },
      }),
      payment({
        id: "eligible",
        status: "succeeded",
        amount_cents: 10000,
        donation: { ...payment().donation, id: "don-eligible", status: "succeeded" },
      }),
    ];
    expect(summarizePayments(rows, []).awaitingReceipt).toBe(3);
  });
});

describe("finance action labels", () => {
  test("map known finance actions, fall back to the raw action", () => {
    expect(zh.financeAction("payment.mark_received")).toBe("標記已收款");
    expect(zh.financeAction("receipt.issue")).toBe("發收條");
    expect(zh.financeAction("receipt.void")).toBe("作廢收條");
    expect(zh.financeAction("something.else")).toBe("something.else");
  });

  test("English names each action and falls back to the raw action", () => {
    expect(en.financeAction("payment.mark_received")).toBe("Marked as received");
    expect(en.financeAction("receipt.issue")).toBe("Receipt issued");
    expect(en.financeAction("receipt.void")).toBe("Receipt voided");
    expect(en.financeAction("something.else")).toBe("something.else");
  });
});

describe("payment search params", () => {
  test("builds stable list params with q mapped from search", () => {
    expect(
      buildPaymentSearchParams({
        search: "  Ada Wong  ",
        status: "succeeded",
        provider: "fps",
        page: 3,
        pageSize: 50,
      }).toString(),
    ).toBe("q=Ada+Wong&status=succeeded&provider=fps&page=3&pageSize=50");
  });

  test("always includes safe page defaults for the list request", () => {
    expect(
      buildPaymentSearchParams({ search: "", status: "all", provider: "all" }).toString(),
    ).toBe("page=1&pageSize=25");
  });

  test("builds export params without pagination", () => {
    expect(
      buildPaymentExportSearchParams({
        search: "REF-9",
        status: "pending",
        provider: "all",
      }).toString(),
    ).toBe("q=REF-9&status=pending");
  });

  test("export params use the same active filters as the list without page values", () => {
    const listParams = buildPaymentSearchParams({
      search: "Ada",
      status: "succeeded",
      provider: "stripe",
      page: 4,
      pageSize: 25,
    });
    const exportParams = buildPaymentExportSearchParams({
      search: "Ada",
      status: "succeeded",
      provider: "stripe",
    });

    expect(listParams.toString()).toBe("q=Ada&status=succeeded&provider=stripe&page=4&pageSize=25");
    expect(exportParams.toString()).toBe("q=Ada&status=succeeded&provider=stripe");
  });

  test("server schema trims q and clamps unsafe pagination", () => {
    expect(adminPaymentSearchSchema.parse({ q: " Ada ", page: "0", pageSize: "500" })).toEqual({
      q: "Ada",
      status: "all",
      provider: "all",
      createdFrom: undefined,
      createdTo: undefined,
      sort: "created_at",
      direction: "desc",
      page: 1,
      pageSize: 25,
    });
  });
});

test("COD filter survives request parsing and retains existing finance permissions", () => {
  expect(adminPaymentSearchSchema.parse({ provider: "cod" }).provider).toBe("cod");
  expect(en.providerNames.cod).toBe("AlipayHK (COD)");
  expect(zh.providerNames.cod).toBe("AlipayHK（COD）");
  const pending = payment({ provider: "cod" });
  expect(canReconcile(pending, "treasurer")).toBe(false);
  const paid = payment({
    ...pending,
    status: "succeeded",
    donation: { ...pending.donation, status: "succeeded" },
  });
  expect(canIssueReceipt(paid, [], "treasurer")).toBe(true);
  expect(canIssueReceipt(paid, [], "admin")).toBe(true);
  expect(canIssueReceipt(paid, [], "staff")).toBe(false);
});

describe("receipt publication", () => {
  const receipt = (overrides: Partial<AdminReceiptRow> = {}): AdminReceiptRow => ({
    id: "r-1",
    receipt_no: "HKSCDA-2026-000001",
    donation_ids: ["don-1"],
    status: "issued",
    published_at: null,
    ...overrides,
  });

  test("an unpublished receipt reads as awaiting the check, not as issued", () => {
    const pill = receiptPill(
      payment({ donation: { ...payment().donation, id: "don-1" } }),
      [receipt()],
      zh,
    );
    expect(pill).toEqual({ tone: "warning", label: zh.receiptPendingReview });
  });

  test("a published receipt reads as issued", () => {
    const pill = receiptPill(
      payment({ donation: { ...payment().donation, id: "don-1" } }),
      [receipt({ published_at: "2026-10-01T00:00:00Z" })],
      zh,
    );
    expect(pill).toEqual({ tone: "success", label: zh.receiptIssued("HKSCDA-2026-000001") });
  });

  test("only a treasurer or admin may publish, and only while it is unpublished", () => {
    const row = payment({ donation: { ...payment().donation, id: "don-1" } });
    expect(canPublishReceipt(row, [receipt()], "treasurer")).toBe(true);
    expect(canPublishReceipt(row, [receipt()], "staff")).toBe(false);
    expect(canPublishReceipt(row, [], "treasurer")).toBe(false);
  });
});

test("date, sort and page-size filters are serialized for lists and exports", () => {
  const filters = {
    search: "",
    status: "succeeded" as const,
    provider: "all" as const,
    createdFrom: "2026-10-01",
    createdTo: "2026-10-31",
    sort: "amount_cents" as const,
    direction: "asc" as const,
  };
  expect(buildPaymentSearchParams({ ...filters, page: 2, pageSize: 50 }).toString()).toBe(
    "status=succeeded&createdFrom=2026-10-01&createdTo=2026-10-31&sort=amount_cents&direction=asc&page=2&pageSize=50",
  );
  expect(buildPaymentExportSearchParams(filters).toString()).toBe(
    "status=succeeded&createdFrom=2026-10-01&createdTo=2026-10-31&sort=amount_cents&direction=asc",
  );
});

test("invalid dates are ignored while sort defaults and Hong Kong day bounds are applied", () => {
  expect(
    adminPaymentSearchSchema.parse({ createdFrom: "2026-02-31", createdTo: "bad" }),
  ).toMatchObject({
    createdFrom: undefined,
    createdTo: undefined,
    sort: "created_at",
    direction: "desc",
  });
  expect(paymentCreatedRangeBounds("2026-10-01", "2026-10-31")).toEqual({
    from: "2026-10-01T00:00:00+08:00",
    before: "2026-11-01T00:00:00+08:00",
  });
  expect(paymentCreatedRangeBounds(undefined, undefined)).toEqual({ from: null, before: null });
});
