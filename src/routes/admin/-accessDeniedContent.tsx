import { useQuery } from "@tanstack/react-query";

import { useAdminPageTitle } from "../../components/admin/adminDocumentTitle";
import { useAdminCopy } from "../../components/admin/i18n/copy";
import {
  adminIdentityQueryOptions,
  firstAllowedAdminRouteForIdentity,
} from "../../lib/admin/pageAccess";
import { accessDeniedCopy } from "./-accessDeniedCopy";

// Kept out of the route file: an extra export there stays in the entry bundle.
export function AccessDeniedContent() {
  const t = useAdminCopy(accessDeniedCopy);
  useAdminPageTitle(t.title);
  const { data } = useQuery(adminIdentityQueryOptions());
  const backHref = firstAllowedAdminRouteForIdentity(data?.admin);

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <section className="w-full max-w-lg rounded-lg border border-[var(--color-border)] bg-white p-6 text-center">
        <h1 className="text-xl font-bold text-[var(--color-panel)]">{t.title}</h1>
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">{t.reason}</p>
        <a
          href={backHref}
          className="mt-5 inline-flex rounded-md bg-[var(--color-panel)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-panel-2)]"
        >
          {t.back}
        </a>
      </section>
    </div>
  );
}
