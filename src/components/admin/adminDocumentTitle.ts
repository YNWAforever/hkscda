import { createContext, useContext, useEffect } from "react";

import type { AdminLanguage } from "../../lib/admin/language";
import type { AdminSection } from "./adminNav";
import { breadcrumbTrail } from "./breadcrumbTrail";
import { adminCommonCopy } from "./i18n/adminCommonCopy";

/**
 * The browser tab title of an admin page: the page's name, then the admin's own name, in the
 * admin language. With no page name the tab shows the admin's name alone.
 */
export function adminDocumentTitle(label: string | null | undefined, language: AdminLanguage) {
  const suffix = adminCommonCopy[language].layout.documentTitleSuffix;
  const name = typeof label === "string" ? label.trim() : "";
  return name ? `${name} · ${suffix}` : suffix;
}

/**
 * The page name the tab shows for `pathname`: the navigation label of the destination the page
 * belongs to, read from the same model as the breadcrumb, so the tab, the breadcrumb and the
 * sidebar name a page the same way. A record page (an animal being edited, a case) uses its
 * destination's name, never the record's. `null` when no destination owns the path.
 */
export function adminPageTitleLabel(
  pathname: string,
  language: AdminLanguage,
  activeSection?: AdminSection,
): string | null {
  const trail = breadcrumbTrail(pathname, language, null, { activeSection });
  return trail.at(-1)?.label ?? null;
}

/**
 * How a page whose name is not a navigation destination (access denied) tells the layout what
 * to put in the tab. Outside an `AdminLayout` there is nothing to tell, and it does nothing.
 */
export const AdminPageTitleContext = createContext<((label: string | null) => void) | null>(null);

/** Call with the page's own name to replace the navigation label in the tab title. */
export function useAdminPageTitle(label: string | null | undefined): void {
  const report = useContext(AdminPageTitleContext);
  const value = label ?? null;
  useEffect(() => {
    if (!report) return;
    report(value);
    return () => report(null);
  }, [report, value]);
}

/**
 * Sets the tab title while the calling page is mounted and puts the previous one back when it
 * leaves. Admin pages render on the client only, so `head()` cannot see the admin language (it
 * lives in the browser); the effect re-runs whenever the title does, which is how it follows the
 * language toggle. The sign-in page sets its own title the same way.
 */
export function useAdminDocumentTitle(title: string): void {
  useEffect(() => {
    const previous = document.title;
    document.title = title;
    return () => {
      document.title = previous;
    };
  }, [title]);
}
