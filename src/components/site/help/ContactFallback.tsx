import { Link } from "@tanstack/react-router";
import { Mail, Smartphone } from "lucide-react";

import { trackHelpEvent } from "../../../lib/help/analytics";
import type { HelpLanguage } from "../../../lib/help/faq";
import { isDonationCancellationQuery } from "../../../lib/help/search";

const fallbackText = {
  "zh-HK": {
    heading: "仍然找不到答案？",
    cancellationHeading: "取消定期捐款或助養",
    cancellation: "請聯絡協會職員，確認如何取消定期捐款或助養。",
    contact: "如問題涉及個人資料、付款、收據或申請狀態，請直接聯絡職員處理。",
    volunteering: "暫未找到相符的義工常見問題。你可以瀏覽義工頁了解參與方法，或聯絡職員。",
    volunteerLink: "查看義工參與方法",
  },
  en: {
    heading: "Still need help?",
    cancellationHeading: "Cancel a recurring donation or sponsorship",
    cancellation:
      "Contact HKSCDA staff to confirm how to cancel your recurring donation or sponsorship.",
    contact:
      "For personal data, payment, receipt, or application-status questions, please contact staff directly.",
    volunteering:
      "No FAQ matched your volunteering question. Visit the volunteer page to see how to get involved, or contact staff.",
    volunteerLink: "Visit the volunteer page",
  },
};

export function ContactFallback({
  language,
  query,
  volunteerLink = false,
}: {
  language: HelpLanguage;
  query?: string;
  volunteerLink?: boolean;
}) {
  const copy = fallbackText[language];
  const cancellation = query !== undefined && isDonationCancellationQuery(query);
  function trackFallback() {
    trackHelpEvent("help_contact_fallback", {
      language,
      query,
    });
  }

  return (
    <section className="rounded-lg border border-dashed border-[var(--color-primary)] bg-[var(--color-primary-highlight)] p-4">
      <h3 className="font-display text-base font-bold text-[var(--color-panel)]">
        {cancellation ? copy.cancellationHeading : copy.heading}
      </h3>
      <p className="mt-1 text-sm leading-6 text-[var(--color-text-muted)]">
        {cancellation ? copy.cancellation : volunteerLink ? copy.volunteering : copy.contact}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {volunteerLink && (
          <Link to="/volunteer" className="btn-primary min-h-11 text-xs">
            {copy.volunteerLink}
          </Link>
        )}
        <a
          href="tel:+85298641089"
          onClick={trackFallback}
          className="btn-primary min-h-11 whitespace-nowrap bg-[var(--color-panel)] text-xs hover:bg-[var(--color-panel)]/90"
        >
          <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
          9864 1089
        </a>
        <a
          href="mailto:info@hkscda.com"
          onClick={trackFallback}
          className="btn-secondary min-h-11 whitespace-nowrap bg-white text-xs hover:bg-[var(--color-surface-offset)]"
        >
          <Mail className="h-3.5 w-3.5" aria-hidden="true" />
          info@hkscda.com
        </a>
      </div>
    </section>
  );
}
