import { Link } from "@tanstack/react-router";

import { useAdminLanguage } from "./adminI18n";
import { breadcrumbTrail, type BreadcrumbOptions } from "./breadcrumbTrail";

/**
 * The one breadcrumb of an admin page: group, destination and, on a record page, the record.
 * `AdminLayout` renders it; a page never draws its own. It renders nothing for a page that has no
 * destination in the navigation (such as the access-denied page).
 */
export function AdminBreadcrumb({
  pathname,
  recordName,
  ...options
}: {
  pathname: string;
  recordName?: string | null;
} & BreadcrumbOptions) {
  const { copy, language } = useAdminLanguage();
  const trail = breadcrumbTrail(pathname, language, recordName, options);
  if (trail.length === 0) return null;

  return (
    <nav aria-label={copy.layout.breadcrumb} className="text-xs text-[var(--color-text-muted)]">
      <ol className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
        {trail.map((crumb, index) => {
          const last = index === trail.length - 1;
          return (
            <li
              key={`${index}-${crumb.label}`}
              aria-current={last ? "page" : undefined}
              className="inline-flex min-w-0 items-center"
            >
              {index > 0 && (
                <span aria-hidden className="mx-1 text-[var(--color-border)]">
                  /
                </span>
              )}
              {crumb.to && !last ? (
                <Link
                  to={crumb.to}
                  className="inline-flex min-h-11 items-center rounded px-1 underline underline-offset-4 hover:text-[var(--color-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                >
                  {crumb.label}
                </Link>
              ) : (
                <span className="break-words px-1 py-3">{crumb.label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
