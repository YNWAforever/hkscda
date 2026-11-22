import type { SponsorshipTermsAvailability } from "../sponsorship/terms.functions";
import type { HelpFaq, HelpLanguage } from "./faq";

const sponsorshipContactCopy = {
  "zh-HK": {
    unavailable: "網上助養暫未開放。歡迎聯絡本會職員查詢助養安排。",
    unconfirmed: "歡迎聯絡本會職員，查詢目前的助養安排。",
    label: "電郵查詢助養",
  },
  en: {
    unavailable:
      "Online sponsorship is currently unavailable. Contact our staff to ask about sponsorship.",
    unconfirmed: "Contact our staff to confirm the current sponsorship arrangements.",
    label: "Email staff about sponsorship",
  },
};

export function withSponsorshipAvailability(
  faqs: HelpFaq[],
  language: HelpLanguage,
  availability: SponsorshipTermsAvailability | undefined,
): HelpFaq[] {
  if (availability?.status === "loaded" && availability.terms[language]) return faqs;

  const copy = sponsorshipContactCopy[language];
  const answer = availability?.status === "loaded" ? copy.unavailable : copy.unconfirmed;
  return faqs.map((faq) => {
    if (faq.cta?.analyticsAction !== "start_sponsorship_pledge") return faq;

    return {
      ...faq,
      answer: { ...faq.answer, [language]: answer },
      cta: {
        href: "mailto:info@hkscda.com",
        label: {
          "zh-HK": sponsorshipContactCopy["zh-HK"].label,
          en: sponsorshipContactCopy.en.label,
        },
        analyticsAction: faq.cta.analyticsAction,
      },
    };
  });
}
