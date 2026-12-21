import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import type { AdminRole } from "../../lib/admin/access";
import { cn } from "../../lib/utils";
import { useAdminLanguage } from "./adminI18n";
import type { AdminNavigationGroup } from "./adminNav";
import { contentWorkspaceCopy } from "./content/contentWorkspaceCopy";
import { useAdminCopy } from "./i18n/copy";
import {
  VOLUNTEER_ADVANCED_PAGES,
  VOLUNTEER_WORKSPACE_GROUPS,
  getVolunteerNavigation,
  getVolunteerWorkspacePage,
} from "./volunteerWorkspace";
import { volunteerWorkspaceCopy } from "./volunteerWorkspaceCopy";
import {
  ADOPTION_WORKSPACE_ORDER,
  DONATION_WORKSPACE_ORDER,
  getContentWorkspaceTab,
  type ContentWorkspaceTab,
} from "./workspaceNav";

const TAB_CLASS =
  "inline-flex min-h-11 shrink-0 items-center rounded-lg border px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]";
const SUB_TAB_CLASS =
  "inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg border px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]";

function tabClass(active: boolean) {
  return cn(
    TAB_CLASS,
    active
      ? "border-[var(--color-primary)] bg-[var(--color-primary-highlight)] text-[var(--color-primary)]"
      : "border-[var(--color-border)] text-[var(--color-text)] hover:bg-[var(--color-surface-offset)]",
  );
}

function subTabClass(active: boolean) {
  return cn(
    SUB_TAB_CLASS,
    active
      ? "border-[var(--color-primary)] bg-[var(--color-primary-highlight)] font-semibold text-[var(--color-primary)]"
      : "border-transparent text-[var(--color-text-muted)] hover:bg-[var(--color-surface-offset)] hover:text-[var(--color-text)]",
  );
}

function SimpleWorkspaceNav({
  group,
  activeIds,
  order,
}: {
  group: AdminNavigationGroup;
  activeIds: Set<string>;
  order?: readonly string[];
}) {
  const { copy } = useAdminLanguage();
  const items = order
    ? order.flatMap((id) => group.items.find((item) => item.id === id) ?? [])
    : group.items;
  return (
    <nav aria-label={copy.layout.workspaceNavigation} className="mt-3">
      <div className="flex max-w-full flex-wrap gap-2">
        {items.map((item) => {
          const active = activeIds.has(item.id);
          return (
            <Link
              key={item.id}
              to={item.to}
              aria-current={active ? "page" : undefined}
              className={tabClass(active)}
            >
              {copy.navItems[item.id]}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

function VolunteerWorkspaceNav({
  group,
  activeIds,
  pathname,
  adminRole,
}: {
  group: AdminNavigationGroup;
  activeIds: Set<string>;
  pathname: string;
  adminRole: AdminRole | null;
}) {
  const { copy: customCopy } = useAdminLanguage();
  const copy = useAdminCopy(volunteerWorkspaceCopy);
  const pages = getVolunteerNavigation(adminRole);
  const currentPage = getVolunteerWorkspacePage(pathname);
  const internshipsAvailable = group.items.some((item) => item.id === "internships");
  const internshipsActive = activeIds.has("internships");
  const activeTab = currentPage?.group ?? (internshipsActive ? "people" : "today");
  const activePages = pages.filter((page) => page.group === activeTab);
  const advancedPages = activePages.filter((page) => VOLUNTEER_ADVANCED_PAGES.includes(page.id));
  const primaryPages = activePages.filter((page) => !VOLUNTEER_ADVANCED_PAGES.includes(page.id));
  const advancedActive = currentPage ? VOLUNTEER_ADVANCED_PAGES.includes(currentPage.id) : false;
  const [advancedOpen, setAdvancedOpen] = useState(advancedActive);
  useEffect(() => {
    setAdvancedOpen(advancedActive);
  }, [advancedActive, pathname]);

  return (
    <nav aria-label={customCopy.layout.workspaceNavigation} className="mt-3 space-y-2">
      <div className="flex max-w-full flex-wrap gap-2">
        {VOLUNTEER_WORKSPACE_GROUPS.map((tab) => {
          const tabPages = pages.filter((page) => page.group === tab);
          if (tabPages.length === 0) return null;
          const active = tab === activeTab;
          return (
            <Link
              key={tab}
              to={tabPages[0].to}
              aria-current={active ? "page" : undefined}
              className={tabClass(active)}
            >
              {copy.groups[tab]}
            </Link>
          );
        })}
      </div>
      {activePages.length > 0 && (
        <div
          role="group"
          aria-label={customCopy.layout.workspacePages}
          className="flex flex-wrap items-center gap-2"
        >
          {primaryPages.map((page) => {
            const active = currentPage?.id === page.id;
            return (
              <Link
                key={page.id}
                to={page.to}
                aria-current={active ? "page" : undefined}
                className={subTabClass(active)}
              >
                {copy.pages[page.id].label}
              </Link>
            );
          })}
          {activeTab === "people" && internshipsAvailable && (
            <Link
              to="/admin/internships"
              aria-current={internshipsActive ? "page" : undefined}
              className={subTabClass(internshipsActive)}
            >
              {customCopy.navItems.internships}
            </Link>
          )}
          {activeTab === "settings" && advancedPages.length > 0 && (
            <details
              className="w-full"
              open={advancedOpen}
              onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
            >
              <summary className="inline-flex min-h-11 w-fit cursor-pointer items-center rounded-lg px-1 text-sm font-semibold text-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]">
                {copy.advancedTools}
              </summary>
              <div className="mt-1 flex flex-wrap gap-2">
                {advancedPages.map((page) => {
                  const active = currentPage?.id === page.id;
                  return (
                    <Link
                      key={page.id}
                      to={page.to}
                      aria-current={active ? "page" : undefined}
                      className={subTabClass(active)}
                    >
                      {copy.pages[page.id].label}
                    </Link>
                  );
                })}
              </div>
            </details>
          )}
        </div>
      )}
    </nav>
  );
}

function ContentWorkspaceNav({ pathname }: { pathname: string }) {
  const { copy: customCopy } = useAdminLanguage();
  const copy = useAdminCopy(contentWorkspaceCopy);
  const searchStr = useRouterState({
    select: (state) => (state.location as { searchStr?: string }).searchStr ?? "",
  });
  const activeTab: ContentWorkspaceTab = getContentWorkspaceTab(pathname, searchStr);
  const tabs: { id: ContentWorkspaceTab; label: string }[] = [
    { id: "pages", label: copy.tabs.pages },
    { id: "library", label: copy.tabs.library },
    { id: "review", label: copy.tabs.review },
    { id: "site", label: copy.tabs.site },
  ];
  return (
    <nav aria-label={customCopy.layout.workspaceNavigation} className="mt-3">
      <div className="flex max-w-full flex-wrap gap-2">
        {tabs.map((tab) => {
          const active = tab.id === activeTab;
          const className = tabClass(active);
          const current = active ? "page" : undefined;
          if (tab.id === "pages") {
            return (
              <Link
                key={tab.id}
                to="/admin/content/pages"
                aria-current={current}
                className={className}
              >
                {tab.label}
              </Link>
            );
          }
          if (tab.id === "library") {
            return (
              <Link
                key={tab.id}
                to="/admin/content/library"
                aria-current={current}
                className={className}
              >
                {tab.label}
              </Link>
            );
          }
          if (tab.id === "site") {
            return (
              <Link
                key={tab.id}
                to="/admin/content/site"
                aria-current={current}
                className={className}
              >
                {tab.label}
              </Link>
            );
          }
          return (
            <Link
              key={tab.id}
              to="/admin/content"
              search={{ quality: "expired" }}
              aria-current={current}
              className={className}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function AdminWorkspaceNavigation({
  group,
  activeIds,
  pathname,
  adminRole,
}: {
  group: AdminNavigationGroup;
  activeIds: Set<string>;
  pathname: string;
  adminRole: AdminRole | null;
}) {
  switch (group.id) {
    case "volunteers":
      return (
        <VolunteerWorkspaceNav
          group={group}
          activeIds={activeIds}
          pathname={pathname}
          adminRole={adminRole}
        />
      );
    case "promotion":
      return <ContentWorkspaceNav pathname={pathname} />;
    case "adoptions":
      return (
        <SimpleWorkspaceNav group={group} activeIds={activeIds} order={ADOPTION_WORKSPACE_ORDER} />
      );
    case "donations":
      return (
        <SimpleWorkspaceNav group={group} activeIds={activeIds} order={DONATION_WORKSPACE_ORDER} />
      );
    case "system":
      return null;
    default:
      return <SimpleWorkspaceNav group={group} activeIds={activeIds} />;
  }
}
