import { adminStaticShellCopy } from "./AdminStaticShellCopy";

const copy = adminStaticShellCopy.zh;

/**
 * Client-only admin pages have no data to server-render, but the route shell still paints
 * immediately. This keeps the sidebar/header geometry stable and exposes only the public app
 * name and a loading status: no identity, role-filtered navigation, counts, or records.
 */
export function AdminStaticShell() {
  return (
    <div className="flex min-h-dvh bg-[var(--color-bg)]" data-admin-static-shell>
      <aside
        aria-hidden="true"
        className="hidden w-60 flex-shrink-0 flex-col bg-[var(--color-panel)] md:flex"
      >
        <div className="border-b border-[var(--color-panel-2)] p-4">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--color-text-inverse)]">
            {copy.appTitle}
          </span>
        </div>
        <div className="space-y-2 p-3">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="h-9 rounded-lg bg-[var(--color-panel-2)]" />
          ))}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header
          aria-hidden="true"
          className="flex h-14 items-center border-b border-[var(--color-border)] bg-[var(--color-surface)] px-4 md:hidden"
        >
          <span className="text-sm font-bold uppercase tracking-wider text-[var(--color-text)]">
            {copy.appTitle}
          </span>
        </header>

        <main aria-busy="true" aria-label={copy.loading} className="min-w-0 flex-1 p-4 sm:p-6">
          <div aria-hidden="true" className="space-y-4">
            <div className="h-7 w-48 animate-pulse rounded bg-[var(--color-surface-offset)]" />
            <div className="h-4 w-80 max-w-full animate-pulse rounded bg-[var(--color-surface-offset)]" />
            <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
              <div className="space-y-3">
                <div className="h-10 w-full animate-pulse rounded bg-[var(--color-surface-offset)]" />
                <div className="h-10 w-full animate-pulse rounded bg-[var(--color-surface-offset)]" />
                <div className="h-10 w-2/3 animate-pulse rounded bg-[var(--color-surface-offset)]" />
              </div>
            </div>
          </div>
          <span role="status" className="sr-only">
            {copy.loading}
          </span>
        </main>
      </div>
    </div>
  );
}
