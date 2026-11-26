import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { DocumentSlot } from "@/lib/documents/types";
import type { PublicPaymentMethod } from "@/lib/paymentPublicConfig/types";

const ALL_METHODS: PublicPaymentMethod[] = [
  { method: "stripe", displayLabelZh: "信用卡", displayLabelEn: "Card", details: {} },
  { method: "alipayhk", displayLabelZh: "AlipayHK", displayLabelEn: "AlipayHK", details: {} },
  { method: "fps", displayLabelZh: "轉數快 FPS", displayLabelEn: "FPS", details: {} },
  { method: "payme", displayLabelZh: "PayMe", displayLabelEn: "PayMe", details: {} },
  { method: "paypal", displayLabelZh: "PayPal", displayLabelEn: "PayPal", details: {} },
];

function weddingSlot(language: "zh-HK" | "en", fileUrl: string): DocumentSlot {
  return {
    id:
      language === "zh-HK"
        ? "11111111-1111-4111-8111-111111111111"
        : "22222222-2222-4222-8222-222222222222",
    slotKey: "wedding_gift_return_plan",
    language,
    isPublished: true,
    document: {
      id:
        language === "zh-HK"
          ? "33333333-3333-4333-8333-333333333333"
          : "44444444-4444-4444-8444-444444444444",
      kind: "wedding_form",
      title: language === "zh-HK" ? "婚宴回禮計劃表格" : "Wedding donation form",
      language,
      bucketName: "site-documents",
      objectPath: `wedding-forms/${language}.pdf`,
      fileUrl,
      mimeType: "application/pdf",
      byteSize: 1000,
      checksumSha256: null,
      isPublished: true,
      sortOrder: 0,
      createdAt: "2026-07-18T00:00:00.000Z",
      updatedAt: "2026-07-18T00:00:00.000Z",
    },
  };
}

test("bounds the donor fields to what the checkout API accepts", async () => {
  // The API takes HK$10–10,000 and a donor phone of at most 40 characters. Without these
  // bounds the browser let a larger gift or a longer phone through and the donor saw only
  // the generic "could not start checkout" error.
  const { DonatePage } = await import("./donate");
  const { donationRequestSchema } = await import("@/lib/donations/domain");
  const html = renderToStaticMarkup(
    <DonatePage initialSlots={[]} initialMethods={ALL_METHODS} initialSearch={{}} />,
  );
  const shape = donationRequestSchema.shape;
  expect(shape.amountCents.maxValue).toBe(1_000_000);
  expect(html).toMatch(/id="donation-custom-amount"[^>]*min="10"[^>]*max="10000"/);
  expect(html).toMatch(/id="donor-phone"[^>]*maxLength="40"/i);
  expect(html).toMatch(/id="donor-name"[^>]*maxLength="120"/i);
  expect(html).toMatch(/id="donor-email"[^>]*maxLength="254"/i);
});

test("renders the optional purpose note and language-aware wedding forms", async () => {
  const { DonatePage } = await import("./donate");
  const zhWedding = weddingSlot("zh-HK", "https://documents.example/wedding-zh.pdf");
  const enWedding = weddingSlot("en", "https://documents.example/wedding-en.pdf");

  const html = renderToStaticMarkup(
    <DonatePage
      initialSlots={[zhWedding, enWedding]}
      initialMethods={ALL_METHODS}
      initialSearch={{ purpose: "medical" }}
    />,
  );

  expect(html).toContain("其他捐款用途（婚宴／活動／粉絲籌款 等）");
  expect(html).toContain('name="customPurpose"');
  expect(html).toContain('id="receipts"');
  expect(html).toContain("已捐款並需要收據");
  expect(html).toMatch(/aria-pressed="true"[^>]*>醫療基金/);
  expect(html).toContain("💍 Share the Love – 婚宴回禮計劃");
  expect(html).toContain(
    "以婚禮分享愛心，賓客祝福化作救援能量。填寫表格，我們會與您聯絡安排感謝證書及小卡。",
  );
  expect(html).toContain('href="https://documents.example/wedding-zh.pdf"');
  expect(html).toContain("下載表格 / Download Form");
  expect(html).toContain('href="https://documents.example/wedding-en.pdf"');
  expect(html).toContain("English form");
  const externalLinks = html.match(/target="_blank"/g) ?? [];
  for (const href of [
    "https://documents.example/wedding-zh.pdf",
    "https://documents.example/wedding-en.pdf",
  ]) {
    expect(html).toContain(`href="${href}"`);
  }
  // Every new-tab link must carry the opener guard.
  expect(html.match(/rel="noopener noreferrer"/g)).toHaveLength(externalLinks.length);

  const englishHtml = renderToStaticMarkup(
    <DonatePage
      initialSlots={[zhWedding, enWedding]}
      initialMethods={ALL_METHODS}
      initialSearch={{ lang: "en" }}
    />,
  );
  expect(englishHtml).toContain("Share the Love – Wedding Favour Programme");
  expect(englishHtml).toContain("cards for your guests");
  expect(englishHtml).toContain('href="/supporter?lang=en"');
  expect(englishHtml).toContain("Already donated and need a receipt?");
  expect(englishHtml).not.toContain("婚宴回禮計劃");

  const singleLanguageHtml = renderToStaticMarkup(
    <DonatePage initialSlots={[enWedding]} initialMethods={ALL_METHODS} initialSearch={{}} />,
  );
  expect(singleLanguageHtml).toContain('href="https://documents.example/wedding-en.pdf"');
  expect(singleLanguageHtml).not.toContain("表格暫時未能提供。");
});

test("keeps the donation page available when optional documents fail to load", async () => {
  const { loadDonationDocumentSlots } = await import("../lib/documents/donation.server");
  let requestedSlotKeys: string[] = [];

  const slots = await loadDonationDocumentSlots(async (slotKeys) => {
    requestedSlotKeys = slotKeys;
    throw new Error("document store unavailable");
  });

  expect(requestedSlotKeys).toEqual(["wedding_gift_return_plan"]);
  expect(slots).toEqual([]);
});

describe("Interim donation page", () => {
  test("renders the six payment methods, receipt application, and wedding form without checkout fields", async () => {
    const { DonationContent } = await import("./donate");
    const html = renderToStaticMarkup(
      <DonationContent
        slots={[weddingSlot("zh-HK", "https://documents.example/wedding-zh.pdf")]}
        checkoutState={{ state: "disabled", methods: [] }}
        search={{}}
      />,
    );
    for (const value of [
      "91/14493",
      "ORG-00041",
      "98641089",
      "8727588",
      "info@hkscda.com",
      "124-511320-838",
      "012-351-1-025023-2",
      "HK Saving Cat And Dog Association Limited",
      "HK$100",
      "每月 25 日前",
      "下一個月中發出",
    ]) {
      expect(html).toContain(value);
    }
    for (const href of [
      "https://qr.payme.hsbc.com.hk/2/576MK9nacE5bXghZiXijHZ",
      "https://goo.gl/X2XsY1",
      "https://hkscda.give.asia",
      "https://w.alipay.hk/s04/NpIxcmR8KO",
      "https://forms.gle/XXGagMjsPmWVW2ou7",
      "https://documents.example/wedding-zh.pdf",
    ]) {
      expect(html).toContain(`href="${href}"`);
    }
    expect(html).toContain("申請退稅收據");
    expect(html).not.toContain("<form");
  });

  test.each([
    ["zh-HK", "醫療捐款", "請在付款前電郵本會"],
    ["en", "Medical donations", "email us before paying"],
  ] as const)(
    "preserves the medical purpose before manual payment in %s",
    async (lang, title, instruction) => {
      const { DonationContent } = await import("./donate");
      const html = renderToStaticMarkup(
        <DonationContent
          slots={[]}
          checkoutState={{ state: "disabled", methods: [] }}
          search={{ purpose: "medical", lang }}
        />,
      );
      const contactLink = `mailto:donation@hkscda.com?subject=${encodeURIComponent(title)}`;
      expect(html).toContain(`>${title}</h2>`);
      expect(html).toContain(instruction);
      expect(html).toContain(`href="${contactLink}"`);
      expect(html.indexOf(contactLink)).toBeLessThan(html.indexOf('id="donation-methods-title"'));
    },
  );

  test("carries an English receipt deep link into the interim donation journey", async () => {
    const { DonationContent } = await import("./donate");
    const html = renderToStaticMarkup(
      <DonationContent
        slots={[weddingSlot("en", "https://documents.example/wedding-en.pdf")]}
        checkoutState={{ state: "disabled", methods: [] }}
        search={{ lang: "en" }}
      />,
    );
    expect(html).toContain('<main lang="en"');
    expect(html).toContain('id="receipts"');
    expect(html).toContain('href="/supporter?lang=en"');
    expect(html).toContain('href="https://forms.gle/XXGagMjsPmWVW2ou7"');
    expect(html).toContain("Share the Love – Wedding Favour Programme");
    expect(html).not.toContain("婚宴回禮計劃");
  });

  test("retains the approved checkout and pending payment returns", async () => {
    const { DonationContent } = await import("./donate");
    const checkout = renderToStaticMarkup(
      <DonationContent
        slots={[]}
        checkoutState={{
          state: "ready",
          methods: [
            {
              ...ALL_METHODS[0],
              configId: "11111111-1111-4111-8111-111111111111",
              configVersion: 1,
              purposes: ["donation"],
            },
          ],
        }}
        search={{ lang: "en" }}
      />,
    );
    expect(checkout).toContain("<form");
    expect(checkout).toContain('href="/supporter?lang=en"');
    expect(checkout).not.toContain("Request a tax receipt");
    const pending = renderToStaticMarkup(
      <DonationContent
        slots={[]}
        checkoutState={{ state: "disabled", methods: [] }}
        search={{ status: "pending", donation: "11111111-1111-4111-8111-111111111111" }}
      />,
    );
    expect(pending).toContain('role="status"');
  });
});

describe("AlipayHK donation checkout", () => {
  test("reconciles checkout selection to the first published payment method", async () => {
    const { isDonationMethodAvailable, reconcileDonationMethod } = await import("./donate");
    const paypalOnly = ALL_METHODS.filter((entry) => entry.method === "paypal");

    expect(reconcileDonationMethod("stripe", paypalOnly)).toBe("paypal");
    expect(reconcileDonationMethod("paypal", paypalOnly)).toBe("paypal");
    expect(reconcileDonationMethod("stripe", [])).toBeNull();
    expect(isDonationMethodAvailable("stripe", paypalOnly)).toBe(false);
    expect(isDonationMethodAvailable("paypal", paypalOnly)).toBe(true);
    expect(isDonationMethodAvailable(null, paypalOnly)).toBe(false);
  });

  test("keeps every provider hidden until the production activation gate is approved", async () => {
    const { DonatePage } = await import("./donate");

    const html = renderToStaticMarkup(
      <DonatePage initialSlots={[]} initialMethods={ALL_METHODS} initialSearch={{}} />,
    );

    expect(html).toContain("網上捐款尚未啟用");
    expect(html).toContain("付款服務完成正式審批後");
    expect(html).not.toContain(">信用卡<");
    expect(html).not.toContain(">PayPal<");
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
  });

  test("selects PayPal when it is the only published method", async () => {
    const { DonatePage } = await import("./donate");
    const html = renderToStaticMarkup(
      <DonatePage
        initialSlots={[]}
        initialMethods={ALL_METHODS.filter((entry) => entry.method === "paypal")}
        initialSearch={{}}
        checkoutEnabled
      />,
    );

    expect(html).toMatch(/aria-pressed="true"[^>]*>.*PayPal/s);
    expect(html).not.toContain(">信用卡<");
  });

  test("renders Card and AlipayHK as separate payment methods", async () => {
    const { DonatePage } = await import("./donate");

    const html = renderToStaticMarkup(
      <DonatePage
        initialSlots={[]}
        initialMethods={ALL_METHODS}
        initialSearch={{}}
        checkoutEnabled
      />,
    );

    expect(html).toContain(">信用卡<");
    expect(html).not.toContain("信用卡 / Alipay");
    expect(html).toContain("AlipayHK");
    expect(html).toContain("轉數快 FPS");
    expect(html).toContain("PayMe");
    expect(html).toContain("PayPal");
  });

  test("renders no method buttons when the config-driven list is empty", async () => {
    const { DonatePage } = await import("./donate");

    // checkoutEnabled is true here so this exercises the "checkout is on but
    // no methods are published yet" branch, not the checkout-disabled notice.
    const html = renderToStaticMarkup(
      <DonatePage initialSlots={[]} initialMethods={[]} initialSearch={{}} checkoutEnabled />,
    );

    expect(html).toContain("付款服務完成正式審批後");
    expect(html).not.toContain(">信用卡<");
    expect(html).not.toContain(">AlipayHK<");
    expect(html).not.toContain(">轉數快 FPS<");
    expect(html).not.toContain(">PayMe<");
    expect(html).not.toContain(">PayPal<");
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
  });

  test("renders a method button per configured method, in the given order", async () => {
    const { DonatePage } = await import("./donate");

    const html = renderToStaticMarkup(
      <DonatePage
        initialSlots={[]}
        initialMethods={[
          { method: "fps", displayLabelZh: "轉數快 FPS", displayLabelEn: "FPS", details: {} },
          { method: "stripe", displayLabelZh: "信用卡", displayLabelEn: "Card", details: {} },
        ]}
        initialSearch={{}}
        checkoutEnabled
      />,
    );

    expect(html).toContain(">轉數快 FPS<");
    expect(html).toContain(">信用卡<");
    expect(html.indexOf("轉數快 FPS")).toBeLessThan(html.indexOf("信用卡"));
    expect(html).not.toContain("AlipayHK");
    expect(html).not.toContain("PayMe");
    expect(html).not.toContain("PayPal");
  });

  test("builds an AlipayHK request with the checkout experience", async () => {
    const { createDonationRequest } = await import("./donate");

    expect(
      createDonationRequest({
        idempotencyKey: "e15e9832-469b-4710-b2ea-244d8a39aa12",
        amountCents: 30_000,
        expectedConfigVersion: 1,
        purpose: "general",
        customPurpose: "",
        method: "alipayhk",
        checkoutExperience: "wap",
        receiptRequested: true,
        donor: {
          name: "Test Donor",
          email: "donor@example.com",
          phone: "",
          language: "zh-HK",
        },
        consents: { email: true, whatsapp: false },
        turnstileToken: null,
      }),
    ).toMatchObject({ method: "alipayhk", checkoutExperience: "wap" });
  });

  test("treats a COD pending return as waiting, not as a confirmed donation", async () => {
    const { DonatePage, donationStatusMessage } = await import("./donate");

    expect(donationStatusMessage("pending", "zh-HK")).toContain("確認");
    expect(donationStatusMessage("pending", "zh-HK")).not.toContain("多謝您的支持");

    const html = renderToStaticMarkup(
      <DonatePage
        initialSlots={[]}
        initialMethods={ALL_METHODS}
        initialSearch={{ donation: "11111111-1111-4111-8111-111111111111", status: "pending" }}
      />,
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("正在等待付款確認");
  });

  test("records success only after a COD pending return is confirmed by the status poll", async () => {
    const { resolveDonationReturn } = await import("./donate");
    const trackedEvents: unknown[][] = [];
    let pollCalls = 0;

    const state = await resolveDonationReturn(
      "11111111-1111-4111-8111-111111111111",
      {
        context: "general",
        purpose: "general",
        method: "alipayhk",
        value: 300,
        currency: "HKD",
      },
      {
        pollDonationStatus: async () => {
          pollCalls += 1;
          return true;
        },
        markDonationEvent: () => true,
        trackDonationEvent: (...args) => trackedEvents.push(args),
      },
    );

    expect(state).toBe("confirmed");
    expect(pollCalls).toBe(1);
    expect(trackedEvents).toEqual([
      [
        "donation_success",
        {
          context: "general",
          purpose: "general",
          method: "alipayhk",
          value: 300,
          currency: "HKD",
        },
      ],
    ]);
  });

  test("forwards cancellation to the donation status poll", async () => {
    const { resolveDonationReturn } = await import("./donate");
    const controller = new AbortController();
    let receivedSignal: AbortSignal | undefined;

    await resolveDonationReturn("11111111-1111-4111-8111-111111111111", undefined, {
      signal: controller.signal,
      pollDonationStatus: async (_donationId, options) => {
        receivedSignal = options?.signal;
        return false;
      },
    });

    expect(receivedSignal).toBe(controller.signal);
  });

  test("does not record success when a COD pending return remains pending after polling", async () => {
    const { resolveDonationReturn } = await import("./donate");
    const trackedEvents: unknown[][] = [];

    const state = await resolveDonationReturn(
      "11111111-1111-4111-8111-111111111111",
      {
        context: "general",
        purpose: "general",
        method: "alipayhk",
        value: 300,
        currency: "HKD",
      },
      {
        pollDonationStatus: async () => false,
        markDonationEvent: () => true,
        trackDonationEvent: (...args) => trackedEvents.push(args),
      },
    );

    expect(state).toBe("unavailable");
    expect(trackedEvents).toEqual([]);
  });
});

test("uses the shared public-container class, not the pre-port container-wide utility", async () => {
  const { DonatePage } = await import("./donate");

  const html = renderToStaticMarkup(
    <DonatePage initialSlots={[]} initialMethods={ALL_METHODS} initialSearch={{}} />,
  );

  expect(html).toContain("public-container");
  expect(html).not.toContain("container-wide");
});

test("donation contacts use the donation inbox without WhatsApp options", async () => {
  const { DonatePage, createDonationRequest } = await import("./donate");
  for (const checkoutEnabled of [false, true]) {
    const html = renderToStaticMarkup(
      <DonatePage
        initialSlots={[]}
        initialMethods={ALL_METHODS}
        initialSearch={{}}
        checkoutEnabled={checkoutEnabled}
      />,
    );
    expect(html).toContain('href="mailto:donation@hkscda.com"');
    expect(html).toContain("HK SAVING CAT AND DOG ASSOCIATION LIMITED");
    expect(html).not.toContain("info@hkscda.com");
    expect(html).not.toContain("WhatsApp");
    expect(html).not.toContain("wa.me");
    expect(html).not.toContain("donation-whatsapp-consent");
  }
  const payload = createDonationRequest({
    idempotencyKey: "9d6b79b5-5a2b-4b76-8a93-c2e6cf1a7d0a",
    amountCents: 30000,
    expectedConfigVersion: 1,
    purpose: "general",
    customPurpose: "",
    method: "stripe",
    checkoutExperience: "desktop_qr",
    receiptRequested: true,
    donor: { name: "Test", email: "test@example.com", phone: "", language: "zh-HK" },
    consents: { email: true, whatsapp: true },
    turnstileToken: null,
  });
  expect(payload.consents).toEqual({ email: true, whatsapp: false });
});

test("the consent legend follows the page language", async () => {
  const { DonatePage } = await import("./donate");

  const html = renderToStaticMarkup(
    <DonatePage initialSlots={[]} initialMethods={[]} initialSearch={{}} />,
  );

  expect(html).toContain("收據及通訊同意");
  expect(html).not.toContain("Receipts and communication consent");
});

test("gated donation page explains the existing email proof handoff without enabling checkout", async () => {
  const { DonatePage } = await import("./donate");
  const { brand } = await import("../lib/brand/brand");
  const html = renderToStaticMarkup(
    <DonatePage initialSlots={[]} initialMethods={[]} initialSearch={{}} checkoutEnabled={false} />,
  );
  expect(html).toContain("轉帳相片或紀錄電郵");
  expect(html).toContain("金額、付款日期及參考編號");
  expect(html).toContain(`href="mailto:${brand.org.donationEmail}"`);
  expect(html).toMatch(/<fieldset disabled=""/);
  expect(html).toContain("網上捐款尚未啟用");
});
