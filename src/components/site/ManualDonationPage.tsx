import { ArrowUpRight, ReceiptText } from "lucide-react";

import { brand } from "@/lib/brand/brand";
import type { DocumentSlot } from "@/lib/documents/types";
import { WeddingDonationSection } from "./WeddingDonationSection";

const paymentLinks = [
  { label: "PayMe 捐款", href: "https://qr.payme.hsbc.com.hk/2/576MK9nacE5bXghZiXijHZ" },
  { label: "PayPal 捐款", href: "https://goo.gl/X2XsY1" },
  { label: "Give.Asia 每月自動轉賬捐款", href: "https://hkscda.give.asia" },
  { label: "Alipay 支付寶月捐", href: "https://w.alipay.hk/s04/NpIxcmR8KO" },
];

export function ManualDonationPage({ slots }: { slots: DocumentSlot[] }) {
  return (
    <main className="bg-[var(--color-background)]">
      <section className="bg-[var(--color-surface-offset)]" aria-labelledby="donate-title">
        <div className="public-container py-10 lg:py-14">
          <h1
            id="donate-title"
            className="font-display text-4xl font-bold text-[var(--color-panel)]"
          >
            捐助我們
          </h1>
          <p className="mt-4 max-w-3xl leading-7 text-[var(--color-text)]">
            本會為政府認可之慈善機構，請支持我們幫助有需要照顧及救援的毛小孩，所有善款均用於小動物身上。
          </p>
          <p className="mt-3 font-semibold text-[var(--color-panel)]">
            請支援我們的拯救行動，改變生命！
          </p>
          <dl className="mt-5 space-y-1 text-sm leading-6 text-[var(--color-text-muted)]">
            <div className="flex flex-wrap gap-x-2">
              <dt>慈善牌照號碼</dt>
              <dd className="m-0 font-medium">{brand.org.charityFileNumber}</dd>
            </div>
            <div className="flex flex-wrap gap-x-2">
              <dt>漁農署豁免持有動物零售商牌照</dt>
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
          捐款方式
        </h2>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
            <h3 className="mb-3 text-lg font-bold text-[var(--color-panel)]">轉數快 FPS</h3>
            <dl className="m-0 space-y-2 text-sm leading-6">
              <div className="flex flex-wrap gap-x-3">
                <dt className="text-[var(--color-text-muted)]">登記電話號碼</dt>
                <dd className="m-0 font-semibold tabular-nums">98641089</dd>
              </div>
              <div className="flex flex-wrap gap-x-3">
                <dt className="text-[var(--color-text-muted)]">FPS ID</dt>
                <dd className="m-0 font-semibold tabular-nums">8727588</dd>
              </div>
              <div className="flex flex-wrap gap-x-3">
                <dt className="text-[var(--color-text-muted)]">登記電郵</dt>
                <dd className="m-0 break-all font-semibold">{brand.org.email}</dd>
              </div>
            </dl>
          </div>
          <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
            <h3 className="mb-3 text-lg font-bold text-[var(--color-panel)]">銀行轉帳</h3>
            <dl className="m-0 space-y-2 text-sm leading-6">
              <div className="flex flex-wrap gap-x-3">
                <dt className="text-[var(--color-text-muted)]">匯豐銀行</dt>
                <dd className="m-0 font-semibold tabular-nums">124-511320-838</dd>
              </div>
              <div className="flex flex-wrap gap-x-3">
                <dt className="text-[var(--color-text-muted)]">中國銀行</dt>
                <dd className="m-0 font-semibold tabular-nums">012-351-1-025023-2</dd>
              </div>
            </dl>
            <p className="mt-4 text-sm leading-6 text-[var(--color-text)]">
              戶口名稱 <span lang="en">HK Saving Cat And Dog Association Limited</span>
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
                {label}
                <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section
        className="bg-[var(--color-surface-offset)]"
        aria-labelledby="donation-receipt-title"
      >
        <div className="public-container py-10 lg:py-14">
          <h2
            id="donation-receipt-title"
            className="font-display text-2xl font-bold text-[var(--color-panel)]"
          >
            捐款收據
          </h2>
          <p className="mt-3 max-w-3xl leading-7 text-[var(--color-text)]">
            捐款 HK$100 或以上可索取捐款收據以作豁免繳稅（稅務局檔案號碼{" "}
            {brand.org.charityFileNumber}）。
          </p>
          <p className="mt-2 max-w-3xl leading-7 text-[var(--color-text-muted)]">
            有關捐款將於月尾處理（適用於每月 25 日前收到的捐款資料），而正式收據將於下一個月中發出。
          </p>
          <a
            href="https://forms.gle/XXGagMjsPmWVW2ou7"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary mt-5 min-h-11"
          >
            <ReceiptText className="h-4 w-4" aria-hidden="true" />
            申請退稅收據
          </a>
          <p className="mt-3 text-sm leading-6 text-[var(--color-text-muted)]">
            如未能開啟表格，請電郵至{" "}
            <a
              className="font-semibold underline underline-offset-4"
              href={`mailto:${brand.org.donationEmail}`}
            >
              {brand.org.donationEmail}
            </a>
            。
          </p>
        </div>
      </section>

      <WeddingDonationSection slots={slots} />
    </main>
  );
}
