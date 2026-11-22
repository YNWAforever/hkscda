import { Download } from "lucide-react";

import type { DocumentSlot } from "@/lib/documents/types";

export function WeddingDonationSection({
  slots,
  language = "zh-HK",
}: {
  slots: DocumentSlot[];
  language?: "zh-HK" | "en";
}) {
  const available = slots.filter(
    (slot) => slot.slotKey === "wedding_gift_return_plan" && slot.document.fileUrl,
  );
  const primary = available.find((slot) => slot.language === language) ?? available[0];
  const alternate = available.find((slot) => slot.id !== primary?.id);

  return (
    <section className="bg-[var(--color-surface)]">
      <div className="public-container py-10 lg:py-14">
        <div className="max-w-3xl">
          <h2 className="font-display text-2xl font-bold text-[var(--color-panel)] lg:text-3xl">
            💍 Share the Love – 婚宴回禮計劃
          </h2>
          <p className="mt-3 max-w-[60ch] text-sm leading-7 text-[var(--color-text-muted)]">
            以婚禮分享愛心，賓客祝福化作救援能量。填寫表格，我們會與您聯絡安排感謝證書及小卡。
          </p>
          {primary?.document.fileUrl ? (
            <div className="mt-6 flex flex-wrap items-center gap-4">
              <a
                href={primary.document.fileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary min-h-11"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                下載表格 / Download Form
              </a>
              {alternate?.document.fileUrl ? (
                <a
                  href={alternate.document.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm font-semibold text-[var(--color-primary)] underline underline-offset-4"
                >
                  {alternate.language === "en" ? "English form" : "中文表格"}
                </a>
              ) : null}
            </div>
          ) : (
            <p className="mt-5 text-sm text-[var(--color-text-muted)]">表格暫時未能提供。</p>
          )}
        </div>
      </div>
    </section>
  );
}
