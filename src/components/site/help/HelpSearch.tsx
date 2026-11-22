import { useMemo, useState } from "react";
import { Search } from "lucide-react";

import {
  helpCategoryLabels,
  type HelpCategory,
  type HelpFaq,
  type HelpLanguage,
} from "../../../lib/help/faq";
import { describeHelpOutcome } from "../../../lib/help/outcome";
import { recordHelpSearch } from "../../../lib/help/recordSearch";
import {
  isVolunteerHelpQuery,
  requiresStaffContact,
  searchHelpFaqs,
} from "../../../lib/help/search";
import { ContactFallback } from "./ContactFallback";
import { FaqResultCard } from "./FaqResultCard";

const quickTopics: HelpCategory[] = [
  "sponsorship",
  "adoption",
  "tax_receipt",
  "donation",
  "contact",
];

const popularFaqTopics = [
  ["sponsorship", "start_sponsorship_pledge"],
  ["adoption", "start_adoption_application"],
  ["tax_receipt", "open_donation_for_receipt"],
  ["donation", "view_donation_methods"],
] as const;

const topicPrompts: Record<HelpCategory, Record<HelpLanguage, string>> = {
  sponsorship: { "zh-HK": "助養", en: "sponsorship" },
  adoption: { "zh-HK": "領養", en: "adoption" },
  tax_receipt: { "zh-HK": "報稅收據", en: "tax receipt" },
  donation: { "zh-HK": "捐款方法", en: "donation methods" },
  contact: { "zh-HK": "聯絡職員", en: "contact staff" },
};

export function HelpSearch({
  language,
  faqs,
  compact = false,
  surface,
  onContactNavigate,
}: {
  language: HelpLanguage;
  faqs: HelpFaq[];
  compact?: boolean;
  surface: "widget" | "page";
  onContactNavigate?: () => void;
}) {
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const resultLimit = compact ? 3 : 8;

  const response = useMemo(
    () => searchHelpFaqs(submittedQuery, faqs, { language, limit: resultLimit }),
    [faqs, language, resultLimit, submittedQuery],
  );

  const popularFaqs = useMemo(
    () =>
      popularFaqTopics.flatMap(([category, action]) => {
        const candidates = faqs.filter((faq) => faq.category === category);
        const selected =
          candidates.find((faq) => faq.cta?.analyticsAction === action) ?? candidates[0];
        return selected ? [selected] : [];
      }),
    [faqs],
  );

  function runSearch(nextQuery = query) {
    const normalizedQuery = nextQuery.trim();
    setSubmittedQuery(nextQuery);

    if (!normalizedQuery) {
      return;
    }

    const nextResponse = searchHelpFaqs(nextQuery, faqs, { language, limit: resultLimit });
    recordHelpSearch({ query: nextQuery, language, response: nextResponse });
  }

  function handleTopicClick(category: HelpCategory) {
    const nextQuery = topicPrompts[category][language];
    setQuery(nextQuery);
    runSearch(nextQuery);
  }

  const hasQuery = submittedQuery.trim().length > 0;
  const {
    direct: directResult,
    related,
    showFallback,
  } = describeHelpOutcome(response, submittedQuery);
  const showRelated = related.length > 0;

  const inputId = `${surface}-help-query`;
  const compactInputClass =
    "min-h-11 min-w-0 flex-1 rounded-md border border-[var(--color-border)] bg-white px-4 py-2.5 text-sm focus:border-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]";
  const pageInputClass =
    "min-h-11 min-w-0 flex-1 rounded-md border border-[var(--color-border)] bg-white px-4 py-3 text-base focus:border-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]";

  return (
    <div className={compact ? "space-y-3" : "space-y-4"}>
      <div className="flex flex-wrap gap-2">
        {quickTopics.map((category) => (
          <button
            key={category}
            type="button"
            onClick={() => handleTopicClick(category)}
            className="min-h-11 whitespace-nowrap rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-bold text-[var(--color-panel)] transition-colors hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
          >
            {helpCategoryLabels[category][language]}
          </button>
        ))}
      </div>

      <form
        className={`flex gap-2 ${compact ? "items-stretch" : "items-center"}`}
        onSubmit={(event) => {
          event.preventDefault();
          runSearch();
        }}
      >
        <label className="sr-only" htmlFor={inputId}>
          {language === "zh-HK" ? "輸入問題" : "Enter your question"}
        </label>
        <input
          id={inputId}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={
            language === "zh-HK"
              ? "輸入助養、領養、報稅收據或捐款問題"
              : "Ask about sponsorship, adoption, tax receipts, or donations"
          }
          className={compact ? compactInputClass : pageInputClass}
        />
        <button
          type="submit"
          className="btn-primary min-h-11 w-11 shrink-0 p-0"
          aria-label={language === "zh-HK" ? "\u641c\u5c0b\u5e38\u898b\u554f\u984c" : "Search FAQs"}
        >
          <Search className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>

      <div aria-live="polite" className="space-y-3">
        {!hasQuery && popularFaqs.length > 0 && (
          <div className="space-y-3">
            <p className="text-xs font-bold uppercase tracking-widest text-[var(--color-text-muted)]">
              {language === "zh-HK" ? "常見問題" : "Popular questions"}
            </p>
            {popularFaqs.map((faq) => (
              <FaqResultCard
                key={faq.id}
                faq={faq}
                language={language}
                compact={compact}
                onContactNavigate={onContactNavigate}
              />
            ))}
          </div>
        )}

        {directResult && (
          <FaqResultCard
            faq={directResult.faq}
            language={language}
            compact={compact}
            onContactNavigate={onContactNavigate}
          />
        )}

        {showRelated && (
          <div className="space-y-3">
            <p className="text-sm font-bold text-[var(--color-panel)]">
              {language === "zh-HK" ? "可能相關的答案" : "Related answers"}
            </p>
            {related.map((result) => (
              <FaqResultCard
                key={result.faq.id}
                faq={result.faq}
                language={language}
                compact={compact}
                onContactNavigate={onContactNavigate}
              />
            ))}
          </div>
        )}

        {showFallback && (
          <ContactFallback
            language={language}
            query={submittedQuery}
            volunteerLink={
              response.results.length === 0 &&
              isVolunteerHelpQuery(submittedQuery) &&
              !requiresStaffContact(submittedQuery)
            }
          />
        )}
      </div>

      <p className="rounded-lg bg-[var(--color-surface-offset)] px-3 py-2 text-xs leading-5 text-[var(--color-text-muted)]">
        {language === "zh-HK"
          ? "請不要在客服輸入姓名、電話、地址、付款參考、申請答案或上載檔案內容。"
          : "Please do not enter names, phone numbers, addresses, payment references, application answers, or uploaded-file details."}
      </p>
    </div>
  );
}
