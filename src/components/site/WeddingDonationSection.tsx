import { Download } from "lucide-react";

import type { DocumentSlot } from "@/lib/documents/types";

const copy = {
  "zh-HK": {
    title: "💍 Share the Love – 婚宴回禮計劃",
    description:
      "以婚禮分享愛心，賓客祝福化作救援能量。填寫表格，我們會與您聯絡安排感謝證書及小卡。",
    download: "下載表格 / Download Form",
    enForm: "English form",
    zhForm: "中文表格",
    unavailable: "表格暫時未能提供。",
  },
  en: {
    title: "Share the Love – Wedding Favour Programme",
    description:
      "Make a donation in celebration of your wedding. Complete the form and our team will contact you to arrange a certificate of appreciation and cards for your guests.",
    download: "Download form",
    enForm: "English form",
    zhForm: "Chinese form",
    unavailable: "The form is currently unavailable.",
  },
};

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
  const alternate = available.find((slot) => slot.language !== primary?.language);
  const t = copy[language];
  const formLabel = (slot: DocumentSlot) => (slot.language === "en" ? t.enForm : t.zhForm);

  return (
    <section className="bg-[var(--color-surface)]">
      <div className="public-container py-10 lg:py-14">
        <div className="max-w-3xl">
          <h2 className="font-display text-2xl font-bold text-[var(--color-panel)] lg:text-3xl">
            {t.title}
          </h2>
          <p className="mt-3 max-w-[60ch] text-sm leading-7 text-[var(--color-text-muted)]">
            {t.description}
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
                {primary.language === language ? t.download : formLabel(primary)}
              </a>
              {alternate?.document.fileUrl ? (
                <a
                  href={alternate.document.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm font-semibold text-[var(--color-primary)] underline underline-offset-4"
                >
                  {formLabel(alternate)}
                </a>
              ) : null}
            </div>
          ) : (
            <p className="mt-5 text-sm text-[var(--color-text-muted)]">{t.unavailable}</p>
          )}
        </div>
      </div>
    </section>
  );
}
