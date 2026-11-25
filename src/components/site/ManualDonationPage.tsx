import { ArrowUpRight, ReceiptText } from "lucide-react";
import { useState } from "react";

import { brand } from "@/lib/brand/brand";
import type { DocumentSlot } from "@/lib/documents/types";
import type { DonationPurpose } from "@/lib/donations/contracts";
import { DonationLanguageSwitch } from "./DonationLanguageSwitch";
import { WeddingDonationSection } from "./WeddingDonationSection";
import { useDocumentLanguage } from "./useDocumentLanguage";

type Language = "zh-HK" | "en";

const paymentLinks = [
  {
    label: { "zh-HK": "PayMe 捐款", en: "Donate with PayMe" },
    href: "https://qr.payme.hsbc.com.hk/2/576MK9nacE5bXghZiXijHZ",
  },
  {
    label: { "zh-HK": "PayPal 捐款", en: "Donate with PayPal" },
    href: "https://goo.gl/X2XsY1",
  },
  {
    label: {
      "zh-HK": "Give.Asia 每月自動轉賬捐款",
      en: "Set up a monthly donation with Give.Asia",
    },
    href: "https://hkscda.give.asia",
  },
  {
    label: { "zh-HK": "Alipay 支付寶月捐", en: "Set up a monthly donation with Alipay" },
    href: "https://w.alipay.hk/s04/NpIxcmR8KO",
  },
];

const copy = {
  "zh-HK": {
    title: "捐助我們",
    intro:
      "本會為政府認可之慈善機構，請支持我們幫助有需要照顧及救援的毛小孩，所有善款均用於小動物身上。",
    appeal: "請支援我們的拯救行動，改變生命！",
    medicalTitle: "醫療捐款",
    medicalInstructions:
      "如想指定善款作醫療用途，請在付款前電郵本會，確認付款方式及如何註明用途。如為某隻動物捐款，可在電郵內寫上牠的名字。",
    medicalEmail: "電郵查詢醫療捐款安排",
    charity: "慈善牌照號碼",
    exemption: "漁農署豁免持有動物零售商牌照",
    methods: "捐款方式",
    fps: "轉數快 FPS",
    fpsPhone: "登記電話號碼",
    fpsEmail: "登記電郵",
    bankTransfer: "銀行轉帳",
    hsbc: "匯豐銀行",
    bankOfChina: "中國銀行",
    accountName: "戶口名稱",
    receipts: "捐款收據",
    eligibility: `任何金額均可索取捐款收據。認可慈善捐款合計達 HK$100 可按規定申請扣稅（稅務局檔案號碼 ${brand.org.charityFileNumber}）。`,
    receiptSchedule:
      "有關捐款將於月尾處理（適用於每月 25 日前收到的捐款資料），而正式收據將於下一個月中發出。",
    requestReceipt: "申請退稅收據",
    issuedReceipts: "查閱已發出的收據",
    receiptFormRequirement: "網上表格須登入 Google 帳戶。",
    emailAlternative: "沒有 Google 帳戶？你也可以電郵申請收據。",
    emailReceipt: "電郵申請收據",
  },
  en: {
    title: "Donate",
    intro:
      "HKSCDA is a government-recognised charity. All donations support animals that need rescue and care.",
    appeal: "Support our work to rescue animals and change their lives.",
    medicalTitle: "Medical donations",
    medicalInstructions:
      "To request that your gift goes towards medical care, email us before paying to confirm the payment method and how to specify its purpose. If you have a particular animal in mind, include their name.",
    medicalEmail: "Email us about a medical donation",
    charity: "Charity registration number",
    exemption: "AFCD Animal Trader Licence exemption",
    methods: "Donation methods",
    fps: "Faster Payment System (FPS)",
    fpsPhone: "Registered phone number",
    fpsEmail: "Registered email address",
    bankTransfer: "Bank transfer",
    hsbc: "HSBC",
    bankOfChina: "Bank of China",
    accountName: "Account name",
    receipts: "Donation receipts",
    eligibility: `You can request a receipt for any donation amount. Approved charitable donations totalling HK$100 or more may qualify for a tax deduction (Inland Revenue Department file number ${brand.org.charityFileNumber}).`,
    receiptSchedule:
      "Donation details received before the 25th of each month are processed at the end of that month. Official receipts are issued in the middle of the following month.",
    requestReceipt: "Request a tax receipt",
    issuedReceipts: "View issued receipts",
    receiptFormRequirement: "The online form requires a Google account.",
    emailAlternative: "You can also request a receipt by email without a Google account.",
    emailReceipt: "Request a receipt by email",
  },
};

export function ManualDonationPage({
  slots,
  initialLanguage = "zh-HK",
  purpose = "general",
}: {
  slots: DocumentSlot[];
  initialLanguage?: Language;
  purpose?: DonationPurpose;
}) {
  const [language, setLanguage] = useState(initialLanguage);
  useDocumentLanguage(language);
  const t = copy[language];

  return (
    <main lang={language} className="bg-[var(--color-background)]">
      <section className="bg-[var(--color-surface-offset)]" aria-labelledby="donate-title">
        <div className="public-container py-10 lg:py-14">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h1
              id="donate-title"
              className="font-display text-4xl font-bold text-[var(--color-panel)]"
            >
              {t.title}
            </h1>
            <DonationLanguageSwitch language={language} onChange={setLanguage} />
          </div>
          <p className="mt-4 max-w-3xl leading-7 text-[var(--color-text)]">{t.intro}</p>
          {purpose === "medical" ? (
            <section aria-labelledby="medical-purpose-title" className="mt-5 max-w-3xl space-y-2">
              <h2
                id="medical-purpose-title"
                className="text-xl font-bold text-[var(--color-panel)]"
              >
                {t.medicalTitle}
              </h2>
              <p className="leading-7 text-[var(--color-text)]">{t.medicalInstructions}</p>
              <a
                className="inline-flex min-h-11 items-center font-semibold text-[var(--color-primary)] underline"
                href={`mailto:${brand.org.donationEmail}?subject=${encodeURIComponent(t.medicalTitle)}`}
              >
                {t.medicalEmail}
              </a>
            </section>
          ) : (
            <p className="mt-3 font-semibold text-[var(--color-panel)]">{t.appeal}</p>
          )}
          <dl className="mt-5 space-y-1 text-sm leading-6 text-[var(--color-text-muted)]">
            <div className="flex flex-wrap gap-x-2">
              <dt>{t.charity}</dt>
              <dd className="m-0 font-medium">{brand.org.charityFileNumber}</dd>
            </div>
            <div className="flex flex-wrap gap-x-2">
              <dt>{t.exemption}</dt>
              <dd className="m-0 font-medium">{brand.org.afcdLicenceNumber}</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="public-container py-10 lg:py-14" aria-labelledby="donation-methods-title">
        <h2
          id="donation-methods-title"
          className="font-display text-2xl font-bold text-[var(--color-panel)]"
        >
          {t.methods}
        </h2>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
            <h3 className="mb-3 text-lg font-bold text-[var(--color-panel)]">{t.fps}</h3>
            <dl className="m-0 space-y-2 text-sm leading-6">
              <div className="flex flex-wrap gap-x-3">
                <dt className="text-[var(--color-text-muted)]">{t.fpsPhone}</dt>
                <dd className="m-0 font-semibold tabular-nums">98641089</dd>
              </div>
              <div className="flex flex-wrap gap-x-3">
                <dt className="text-[var(--color-text-muted)]">FPS ID</dt>
                <dd className="m-0 font-semibold tabular-nums">8727588</dd>
              </div>
              <div className="flex flex-wrap gap-x-3">
                <dt className="text-[var(--color-text-muted)]">{t.fpsEmail}</dt>
                <dd className="m-0 break-all font-semibold">{brand.org.email}</dd>
              </div>
            </dl>
          </div>
          <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
            <h3 className="mb-3 text-lg font-bold text-[var(--color-panel)]">{t.bankTransfer}</h3>
            <dl className="m-0 space-y-2 text-sm leading-6">
              <div className="flex flex-wrap gap-x-3">
                <dt className="text-[var(--color-text-muted)]">{t.hsbc}</dt>
                <dd className="m-0 font-semibold tabular-nums">124-511320-838</dd>
              </div>
              <div className="flex flex-wrap gap-x-3">
                <dt className="text-[var(--color-text-muted)]">{t.bankOfChina}</dt>
                <dd className="m-0 font-semibold tabular-nums">012-351-1-025023-2</dd>
              </div>
            </dl>
            <p className="mt-4 text-sm leading-6 text-[var(--color-text)]">
              {t.accountName} <span lang="en">HK Saving Cat And Dog Association Limited</span>
            </p>
          </div>
        </div>
        <ul className="m-0 mt-4 grid list-none gap-3 p-0 sm:grid-cols-2">
          {paymentLinks.map(({ label, href }) => (
            <li key={href}>
              <a
                className="flex min-h-12 items-center justify-between gap-3 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm font-semibold text-[var(--color-primary)] hover:underline"
                href={href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {label[language]}
                <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section
        id="receipts"
        className="scroll-mt-28 bg-[var(--color-surface-offset)]"
        aria-labelledby="donation-receipt-title"
      >
        <div className="public-container py-10 lg:py-14">
          <h2
            id="donation-receipt-title"
            className="font-display text-2xl font-bold text-[var(--color-panel)]"
          >
            {t.receipts}
          </h2>
          <p className="mt-3 max-w-3xl leading-7 text-[var(--color-text)]">{t.eligibility}</p>
          <p className="mt-2 max-w-3xl leading-7 text-[var(--color-text-muted)]">
            {t.receiptSchedule}
          </p>
          <p id="receipt-form-requirement" className="mt-4 text-sm">
            {t.receiptFormRequirement}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <a
              href="https://forms.gle/XXGagMjsPmWVW2ou7"
              aria-describedby="receipt-form-requirement"
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary min-h-11"
            >
              <ReceiptText className="h-4 w-4" aria-hidden="true" />
              {t.requestReceipt}
            </a>
            <a
              href={`mailto:${brand.org.donationEmail}`}
              className="btn-secondary min-h-11"
              aria-describedby="receipt-email-alternative"
            >
              {t.emailReceipt}
            </a>
          </div>
          <p id="receipt-email-alternative" className="mt-2 text-sm text-[var(--color-text-muted)]">
            {t.emailAlternative} {brand.org.donationEmail}
          </p>
          <a
            href={language === "en" ? "/supporter?lang=en" : "/supporter"}
            className="text-link mt-3 inline-flex min-h-11 items-center"
          >
            {t.issuedReceipts}
          </a>
        </div>
      </section>

      <WeddingDonationSection slots={slots} language={language} />
    </main>
  );
}
