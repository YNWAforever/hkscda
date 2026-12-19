import { X } from "lucide-react";

import type { AdminRole } from "../../lib/admin/access";
import { useAdminCopy } from "./i18n/copy";
import { pinnedViewsCopy } from "./pinnedViewsCopy";
import { buildSavedViewHref, clearSavedViewQuery, removePinnedView } from "./savedViewCatalog";
import { usePinnedViews } from "./usePinnedViews";

export function PinnedViewsSection({
  role,
  actorId,
}: {
  role: AdminRole | null | undefined;
  actorId: string | null | undefined;
}) {
  const copy = useAdminCopy(pinnedViewsCopy);
  const views = usePinnedViews(role, actorId);
  if (views.length === 0) return null;
  return (
    <section
      aria-labelledby="pinned-views-heading"
      className="space-y-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
    >
      <div>
        <h2 id="pinned-views-heading" className="text-lg font-semibold text-[var(--color-panel)]">
          {copy.heading}
        </h2>
        <p className="text-sm text-[var(--color-text-muted)]">{copy.hint}</p>
      </div>
      <ul className="flex flex-wrap gap-2">
        {views.map((view) => {
          const label = view.name ?? copy.screens[view.screen];
          return (
            <li
              key={view.id}
              className="inline-flex items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]"
            >
              <a
                href={buildSavedViewHref(view.screen, view.preset)}
                onClick={() => clearSavedViewQuery(view.screen)}
                className="inline-flex min-h-11 items-center px-3 text-sm font-medium text-[var(--color-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              >
                {label}
                {view.isDefault && (
                  <span
                    aria-hidden="true"
                    className="ml-2 rounded-full bg-[var(--color-primary-highlight)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--color-primary)]"
                  >
                    {copy.defaultBadge}
                  </span>
                )}
              </a>
              {actorId && (
                <button
                  type="button"
                  aria-label={copy.unpin(label)}
                  onClick={() => removePinnedView(view.id, actorId)}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-r-lg text-[var(--color-text-muted)] hover:bg-[var(--color-surface-offset)] hover:text-[var(--color-text)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
