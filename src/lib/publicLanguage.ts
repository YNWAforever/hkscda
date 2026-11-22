/**
 * The public site renders Traditional Chinese by default, with an English mode on
 * the receipt and supporter journeys. The `lang` attribute on `<html>` has to follow
 * that choice, otherwise assistive technology reads English copy with Chinese
 * pronunciation rules and translation tools segment it wrongly.
 */
export type PublicDocumentLanguage = "zh-HK" | "en";

const LANGUAGE_TAGS: Record<PublicDocumentLanguage, string> = {
  "zh-HK": "zh-Hant",
  en: "en",
};

/** The `lang` attribute value for a public page language. */
export function publicDocumentLanguageTag(language: PublicDocumentLanguage): string {
  return LANGUAGE_TAGS[language];
}

/**
 * Sets the page language on `root` (the `<html>` element) and returns a function that
 * puts the previous value back.
 */
export function setPublicDocumentLanguage(
  root: { lang: string },
  language: PublicDocumentLanguage,
): () => void {
  const previous = root.lang;
  root.lang = publicDocumentLanguageTag(language);
  return () => {
    root.lang = previous;
  };
}
