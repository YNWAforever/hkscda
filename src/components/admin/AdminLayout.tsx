import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { ListTodo, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import { useRef, useState, type ReactNode, type MouseEvent } from "react";

import { getFirstAllowedAdminRoute } from "../../lib/admin/access";
import { logoutAdminSession } from "../../lib/admin/sessionMemory";
import { signOutAndLeave } from "../../lib/admin/signInFlow";
import { adminIdentityQueryOptions } from "../../lib/admin/pageAccess";
import { cn } from "../../lib/utils";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "../ui/sheet";
import { AdminLanguageProvider, AdminLanguageToggle, useAdminLanguage } from "./adminI18n";
import { AdminHomeRouteContext } from "./adminHomeRoute";
import { AdminBreadcrumb } from "./AdminBreadcrumb";
import { AdminQuickNav } from "./AdminQuickNav";
import { breadcrumbTrail } from "./breadcrumbTrail";
import { BreadcrumbRecordContext } from "./adminBreadcrumbRecord";
import {
  AdminPageTitleContext,
  adminDocumentTitle,
  adminPageTitleLabel,
  useAdminDocumentTitle,
} from "./adminDocumentTitle";
import { ADMIN_NAV_SECTION_ORDER, getAdminNavigation, getActiveAdminNavItemIds } from "./adminNav";
import type { AdminNavigationGroup, AdminSection } from "./adminNav";
import { adminLanguageTag } from "./i18n/pageLanguage";
import { focusPageHeading } from "./focusPageHeading";
import { readCollapsed, writeCollapsed } from "./sidebarPreference";
import { useSessionExpiryRedirect } from "./useSessionExpiryRedirect";

interface AdminLayoutProps {
  children: ReactNode;
  activeSection: AdminSection;
  /**
   * The name of the record this page shows, for the last crumb. A page that owns its record passes
   * it here. A page whose record is loaded by a child reports it with `useBreadcrumbRecordName`.
   * Nothing, empty or blank ends the breadcrumb at the destination.
   */
  recordName?: string | null;
}

function NavList({
  groups,
  activeGroupId,
  collapsed,
  onNavigate,
}: {
  groups: AdminNavigationGroup[];
  activeGroupId: string | null;
  collapsed: boolean;
  onNavigate?: (event: MouseEvent<HTMLAnchorElement>, to: string) => void;
}) {
  const { copy } = useAdminLanguage();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return (
    <nav
      aria-label={copy.layout.primaryNavigation}
      className="flex-1 space-y-1 overflow-y-auto p-2"
    >
      <Link
        to="/admin/tasks"
        onClick={onNavigate ? (event) => onNavigate(event, "/admin/tasks") : undefined}
        aria-label={copy.layout.taskOverview}
        aria-current={pathname === "/admin/tasks" ? "page" : undefined}
        className={cn(
          "mb-2 flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm text-[var(--color-text-inverse)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-text-inverse)]",
          pathname === "/admin/tasks"
            ? "bg-[var(--color-panel-2)]"
            : "hover:bg-[var(--color-panel-2)]",
          collapsed && "md:justify-center md:px-0",
        )}
      >
        <ListTodo className="h-[18px] w-[18px] shrink-0" aria-hidden />
        <span className={cn(collapsed && "md:hidden")}>{copy.layout.taskOverview}</span>
      </Link>
      {ADMIN_NAV_SECTION_ORDER.map((section) => {
        const sectionGroups = groups.filter((group) => group.section === section);
        if (sectionGroups.length === 0) return null;
        const sectionLabel = copy.navSections[section];
        return (
          <div key={section} role="group" aria-label={sectionLabel} className="space-y-1">
            {!collapsed && (
              <p className="px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-inverse)] opacity-70">
                {sectionLabel}
              </p>
            )}
            {sectionGroups.map((group) => {
              const Icon = group.icon;
              const label = copy.navGroups[group.id];
              return (
                <Link
                  key={group.id}
                  to={group.to}
                  onClick={onNavigate ? (event) => onNavigate(event, group.to) : undefined}
                  title={collapsed ? label : undefined}
                  aria-label={label}
                  aria-current={activeGroupId === group.id ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-text-inverse)]",
                    collapsed && "md:justify-center md:px-0",
                    activeGroupId === group.id
                      ? "bg-[var(--color-panel-2)] text-[var(--color-text-inverse)]"
                      : "text-[var(--color-text-inverse)] hover:bg-[var(--color-panel-2)]",
                  )}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
                  <span className={cn(collapsed && "md:hidden")}>{label}</span>
                </Link>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}

function WorkspaceNavigation({
  group,
  activeIds,
}: {
  group: AdminNavigationGroup;
  activeIds: Set<string>;
}) {
  const { copy } = useAdminLanguage();
  // The volunteer workspace already owns its internal destinations and draft guard.
  const items =
    group.id === "volunteers"
      ? group.items.filter((item) => item.id === "volunteers" || item.id === "internships")
      : group.items;
  const activeItem = group.items.find((item) => activeIds.has(item.id));
  return (
    <>
      <p className="mt-2 text-sm text-[var(--color-text-muted)]">
        {copy.navDescriptions[group.id]}
      </p>
      <nav
        aria-label={copy.layout.workspaceNavigation}
        className="mt-3 flex max-w-full gap-2 overflow-x-auto pb-1"
      >
        {items.map((item) => {
          const active =
            activeIds.has(item.id) ||
            (group.id === "volunteers" &&
              item.id === "volunteers" &&
              activeItem?.id !== "internships");
          return (
            <Link
              key={item.id}
              to={item.to}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 shrink-0 items-center rounded-lg border px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
                active
                  ? "border-[var(--color-primary)] bg-[var(--color-primary-highlight)] text-[var(--color-primary)]"
                  : "border-[var(--color-border)] text-[var(--color-text)] hover:bg-[var(--color-surface-offset)]",
              )}
            >
              {copy.navItems[item.id]}
            </Link>
          );
        })}
      </nav>
    </>
  );
}

function AccountFooter({
  email,
  collapsed,
  onLogout,
}: {
  email: string | null;
  collapsed: boolean;
  onLogout: () => void;
}) {
  const { copy } = useAdminLanguage();

  return (
    <div className="border-t border-[var(--color-panel-2)] p-2">
      {!collapsed && email && (
        <p className="truncate px-3 pb-1.5 text-xs text-[var(--color-text-inverse)]" title={email}>
          {email}
        </p>
      )}
      <button
        type="button"
        onClick={onLogout}
        title={collapsed ? copy.common.logout : undefined}
        className={cn(
          "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm text-[var(--color-text-inverse)] transition-colors hover:bg-[var(--color-panel-2)] hover:text-[var(--color-text-inverse)] md:min-h-0 md:py-2",
          collapsed && "md:justify-center md:px-0",
        )}
      >
        <LogOut className="h-[18px] w-[18px] shrink-0" aria-hidden />
        <span className={cn(collapsed && "md:hidden")}>{copy.common.logout}</span>
      </button>
    </div>
  );
}

export function AdminLayout({ children, activeSection, recordName }: AdminLayoutProps) {
  return (
    <AdminLanguageProvider>
      <AdminLayoutShell activeSection={activeSection} recordName={recordName}>
        {children}
      </AdminLayoutShell>
    </AdminLanguageProvider>
  );
}

function AdminLayoutShell({ children, activeSection, recordName }: AdminLayoutProps) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { copy, language } = useAdminLanguage();
  // Read on first render, not in an effect: every admin page mounts its own layout, so an
  // effect re-expanded a collapsed sidebar and animated it shut again on each navigation. The
  // admin routes render on the client only (`ssr: false`), so there is no markup to match.
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickNavOpen, setQuickNavOpen] = useState(false);
  const quickNavReturnFocus = useRef<HTMLElement | null>(null);
  // The record name a child page reports once it has loaded (see `useBreadcrumbRecordName`).
  const [reportedRecordName, setReportedRecordName] = useState<string | null>(null);
  // A page that is no navigation destination (access denied) names itself for the tab title.
  const [reportedPageTitle, setReportedPageTitle] = useState<string | null>(null);
  useAdminDocumentTitle(
    adminDocumentTitle(
      reportedPageTitle ?? adminPageTitleLabel(pathname, language, activeSection),
      language,
    ),
  );
  const focusPageOnClose = useRef(false);
  const queryClient = useQueryClient();
  // A lapsed session sends staff to sign-in and back to this page; a deliberate logout must not.
  const suppressSessionExpiry = useSessionExpiryRedirect(queryClient);
  // beforeLoad already primed this entry for the current navigation, so this is
  // a cache hit with no request. It used to be a second GET /api/admin/me.
  const { data: identity } = useQuery(adminIdentityQueryOptions());
  const email = identity?.admin.email ?? null;
  const adminRole = identity?.admin.role ?? null;
  const quickAdmin =
    identity?.admin && adminRole
      ? {
          authUserId: identity.admin.authUserId,
          role: adminRole,
          status: identity.admin.status,
        }
      : null;

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    writeCollapsed(next);
  }

  function openQuickNav(trigger?: HTMLElement | null) {
    const active = typeof document === "undefined" ? null : document.activeElement;
    quickNavReturnFocus.current =
      trigger ?? (active instanceof HTMLElement && active !== document.body ? active : null);
    setQuickNavOpen(true);
  }

  function handleQuickNavOpenChange(next: boolean) {
    if (next) {
      openQuickNav();
      return;
    }
    setQuickNavOpen(false);
    const target = quickNavReturnFocus.current;
    quickNavReturnFocus.current = null;
    if (target?.isConnected) requestAnimationFrame(() => target.focus());
  }

  async function handleLogout() {
    try {
      await signOutAndLeave({
        suppressSessionExpiry,
        signOut: () => logoutAdminSession(),
        queryClient,
        push: () => {
          void navigate({ to: "/admin/login" });
        },
      });
    } catch (error) {
      // The user has still been sent to sign-in; the failure is only worth a log.
      console.error("Sign-out failed", error);
    }
  }

  const { groups, activeGroupId } = getAdminNavigation(adminRole, pathname, activeSection);
  const activeGroup = groups.find((group) => group.id === activeGroupId);
  const activeIds = new Set(
    getActiveAdminNavItemIds(
      groups.flatMap((group) => group.items),
      pathname,
      activeSection,
    ),
  );
  const animalRoot =
    (pathname === "/admin" || pathname === "/admin/") && activeGroupId === "animals";
  // Until the role is known no group is offered, so the group crumb names it without a link.
  const trailOptions = { activeSection, groupTo: activeGroup?.to ?? null };
  const showBar = breadcrumbTrail(pathname, language, null, trailOptions).length > 0;

  async function handleMobileNavigate(event: MouseEvent<HTMLAnchorElement>, to: string) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    const before = window.location.href;
    await navigate({ to });
    // A cancelled draft blocker must leave the drawer and current page intact.
    if (window.location.href === before && new URL(to, before).href !== before) return;
    focusPageOnClose.current = true;
    setMobileOpen(false);
    requestAnimationFrame(() => focusPageHeading(document));
  }

  return (
    <div className="flex min-h-dvh" lang={adminLanguageTag(language)}>
      <aside
        className={cn(
          "hidden flex-shrink-0 flex-col bg-[var(--color-panel)] text-[var(--color-text-inverse)] transition-[width] duration-200 md:flex",
          collapsed ? "w-16" : "w-60",
        )}
      >
        <div className="border-b border-[var(--color-panel-2)] p-3">
          <div className="flex items-center justify-between">
            {!collapsed && (
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--color-text-inverse)]">
                {copy.common.appTitle}
              </span>
            )}
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={collapsed ? copy.layout.expandSidebar : copy.layout.collapseSidebar}
              className="rounded-md p-1.5 text-[var(--color-text-inverse)] transition-colors hover:bg-[var(--color-panel-2)] hover:text-[var(--color-text-inverse)]"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-5 w-5" />
              ) : (
                <PanelLeftClose className="h-5 w-5" />
              )}
            </button>
          </div>
          {!collapsed && (
            <div className="mt-3">
              <AdminLanguageToggle />
            </div>
          )}
          {adminRole && (
            <button
              type="button"
              onClick={(event) => openQuickNav(event.currentTarget)}
              title={collapsed ? copy.layout.quickNav.trigger : undefined}
              aria-label={copy.layout.quickNav.trigger}
              aria-haspopup="dialog"
              aria-expanded={quickNavOpen}
              aria-controls={quickNavOpen ? "admin-quick-nav-dialog" : undefined}
              className={cn(
                "mt-2 flex min-h-11 w-full items-center gap-2 rounded-lg border border-[var(--color-panel-2)] px-3 text-sm text-[var(--color-text-inverse)] transition-colors hover:bg-[var(--color-panel-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-text-inverse)]",
                collapsed ? "md:justify-center md:px-0" : "justify-between",
              )}
            >
              <span className="flex items-center gap-2">
                <Search className="h-[18px] w-[18px] shrink-0" aria-hidden />
                <span className={cn(collapsed && "md:sr-only")}>
                  {copy.layout.quickNav.trigger}
                </span>
              </span>
              {!collapsed && (
                <kbd className="rounded border border-[var(--color-panel-2)] px-1.5 py-0.5 text-[10px] text-[var(--color-text-inverse)]">
                  {copy.layout.quickNav.shortcut}
                </kbd>
              )}
            </button>
          )}
        </div>
        <NavList groups={groups} activeGroupId={activeGroupId} collapsed={collapsed} />
        <AccountFooter email={email} collapsed={collapsed} onLogout={handleLogout} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center gap-2 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-2 md:hidden">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger
              aria-label={copy.layout.openMenu}
              className="flex h-11 w-11 items-center justify-center rounded-md text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-offset)]"
            >
              <Menu className="h-6 w-6" />
            </SheetTrigger>
            <SheetContent
              side="left"
              aria-describedby={undefined}
              onCloseAutoFocus={(event) => {
                if (focusPageOnClose.current) {
                  event.preventDefault();
                  focusPageOnClose.current = false;
                }
              }}
              className="flex w-64 flex-col gap-0 border-[var(--color-panel-2)] bg-[var(--color-panel)] p-0 text-[var(--color-text-inverse)]"
            >
              <div className="border-b border-[var(--color-panel-2)] px-4 py-4">
                <SheetTitle className="text-xs font-bold uppercase tracking-wider text-[var(--color-text-inverse)]">
                  {copy.common.appTitle}
                </SheetTitle>
                <div className="mt-3">
                  <AdminLanguageToggle />
                </div>
              </div>
              <NavList
                groups={groups}
                activeGroupId={activeGroupId}
                collapsed={false}
                onNavigate={handleMobileNavigate}
              />
              <AccountFooter email={email} collapsed={false} onLogout={handleLogout} />
            </SheetContent>
          </Sheet>
          <span className="text-sm font-bold uppercase tracking-wider text-[var(--color-text)]">
            {copy.common.appTitle}
          </span>
          {adminRole && (
            <button
              type="button"
              onClick={(event) => openQuickNav(event.currentTarget)}
              aria-label={copy.layout.quickNav.trigger}
              aria-haspopup="dialog"
              aria-expanded={quickNavOpen}
              aria-controls={quickNavOpen ? "admin-quick-nav-dialog" : undefined}
              className="ml-auto inline-flex h-11 w-11 items-center justify-center rounded-md text-[var(--color-text)] hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
            >
              <Search className="h-5 w-5" aria-hidden />
            </button>
          )}
        </header>

        <main className="min-w-0 flex-1 bg-[var(--color-bg)]">
          {showBar && (
            <div className="min-w-0 border-b border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-4 md:px-8">
              <AdminBreadcrumb
                pathname={pathname}
                recordName={recordName ?? reportedRecordName}
                {...trailOptions}
              />
              {activeGroup && !animalRoot && (
                <WorkspaceNavigation group={activeGroup} activeIds={activeIds} />
              )}
            </div>
          )}
          <BreadcrumbRecordContext.Provider value={setReportedRecordName}>
            <AdminPageTitleContext.Provider value={setReportedPageTitle}>
              <AdminHomeRouteContext.Provider
                value={identity ? getFirstAllowedAdminRoute(identity.admin.role) : null}
              >
                {children}
              </AdminHomeRouteContext.Provider>
            </AdminPageTitleContext.Provider>
          </BreadcrumbRecordContext.Provider>
        </main>
      </div>
      <AdminQuickNav
        open={quickNavOpen}
        onOpenChange={handleQuickNavOpenChange}
        groups={groups}
        admin={quickAdmin}
      />
    </div>
  );
}
