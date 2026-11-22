import type { SponsorshipLanguage } from "../../../lib/sponsorship/terms.functions";

const messages = {
  "zh-HK": {
    loading: "正在查閱助養條款…",
    unavailable: "網上助養暫未開放。歡迎聯絡本會職員查詢助養安排。",
    error: "暫時未能查閱助養條款。請再試一次，或聯絡本會職員查詢助養安排。",
    contact: "電郵查詢助養",
    retry: "重新查閱條款",
  },
  en: {
    loading: "Checking sponsorship terms…",
    unavailable:
      "Online sponsorship is currently unavailable. Contact our staff to ask about sponsorship.",
    error:
      "Sponsorship terms could not be loaded. Try again or contact our staff to ask about sponsorship.",
    contact: "Email staff about sponsorship",
    retry: "Check terms again",
  },
};

export function SponsorshipAvailabilityNotice({
  language,
  state,
  onRetry,
}: {
  language: SponsorshipLanguage;
  state: "loading" | "unavailable" | "error";
  onRetry: () => void;
}) {
  const copy = messages[language];
  return (
    <div
      lang={language}
      className="space-y-3 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
    >
      <p role="status">{copy[state]}</p>
      {state !== "loading" && (
        <div className="flex flex-wrap gap-2">
          <a href="mailto:info@hkscda.com" className="btn-primary min-h-11">
            {copy.contact}
          </a>
          <button type="button" onClick={onRetry} className="btn-secondary min-h-11">
            {copy.retry}
          </button>
        </div>
      )}
    </div>
  );
}
