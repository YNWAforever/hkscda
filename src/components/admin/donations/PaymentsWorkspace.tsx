import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type MouseEvent } from "react";

import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import { cn } from "../../../lib/utils";
import { useAdminPageCopy } from "../adminPageCopy";
import { useAdminCopy } from "../i18n/copy";
import { PaymentsReconcile, type PaymentsView } from "./PaymentsReconcile";
import { paymentsWorkspaceCopy } from "./paymentsWorkspaceCopy";

type WorkspaceView = Exclude<PaymentsView, "all">;

const TAB_CLASS =
  "inline-flex min-h-11 shrink-0 items-center rounded-lg border px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]";

function readView(): WorkspaceView {
  if (typeof window === "undefined") return "exceptions";
  const raw = new URLSearchParams(window.location.search).get("view");
  return raw === "records" || raw === "tools" ? raw : "exceptions";
}

function tabHref(next: WorkspaceView): string {
  if (typeof window === "undefined") {
    return next === "exceptions" ? "/admin/payments" : `/admin/payments?view=${next}`;
  }
  const url = new URL(window.location.href);
  if (next === "exceptions") url.searchParams.delete("view");
  else url.searchParams.set("view", next);
  url.hash = "";
  return url.pathname + url.search;
}

export function PaymentsWorkspace() {
  const copy = useAdminCopy(paymentsWorkspaceCopy);
  const { pageCopy } = useAdminPageCopy();
  const identity = useQuery(adminIdentityQueryOptions());
  const [view, setView] = useState<WorkspaceView>(readView);
  useEffect(() => {
    const onPop = () => setView(readView());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const adminRole = identity.data?.admin.role ?? null;
  const financeRole = adminRole === "treasurer" || adminRole === "admin";
  const effectiveView: WorkspaceView = financeRole ? view : "records";

  if (identity.isLoading) {
    return (
      <div className="mx-auto w-full max-w-7xl p-3 sm:p-6">
        <p role="status">{pageCopy.common.loading}</p>
      </div>
    );
  }

  function selectView(next: WorkspaceView, event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    const url = new URL(window.location.href);
    if (next === "exceptions") url.searchParams.delete("view");
    else url.searchParams.set("view", next);
    url.hash = "";
    window.history.pushState({}, "", url.pathname + url.search);
    setView(next);
  }

  const views: { id: WorkspaceView; label: string }[] = [
    { id: "exceptions", label: copy.tabs.exceptions },
    { id: "records", label: copy.tabs.records },
    { id: "tools", label: copy.tabs.tools },
  ];

  return (
    <div className="mx-auto w-full max-w-7xl space-y-4 p-3 sm:space-y-5 sm:p-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--color-panel)]">{copy.heading}</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--color-text-muted)]">{copy.intro}</p>
      </div>
      {financeRole && (
        <nav aria-label={copy.navigation} className="flex max-w-full flex-wrap gap-2">
          {views.map((item) => {
            const active = effectiveView === item.id;
            return (
              <a
                key={item.id}
                href={tabHref(item.id)}
                aria-current={active ? "page" : undefined}
                onClick={(event) => selectView(item.id, event)}
                className={cn(
                  TAB_CLASS,
                  active
                    ? "border-[var(--color-primary)] bg-[var(--color-primary-highlight)] text-[var(--color-primary)]"
                    : "border-[var(--color-border)] text-[var(--color-text)] hover:bg-[var(--color-surface-offset)]",
                )}
              >
                {item.label}
              </a>
            );
          })}
        </nav>
      )}
      <PaymentsReconcile view={effectiveView} />
    </div>
  );
}
