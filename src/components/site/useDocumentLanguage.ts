import { useEffect } from "react";

import { setPublicDocumentLanguage, type PublicDocumentLanguage } from "../../lib/publicLanguage";

/**
 * Keeps `<html lang>` in step with the language a public page is rendering.
 * The root document is server rendered as Traditional Chinese, so a page that
 * switches to English has to correct the attribute while it is mounted.
 */
export function useDocumentLanguage(language: PublicDocumentLanguage) {
  useEffect(() => setPublicDocumentLanguage(document.documentElement, language), [language]);
}
