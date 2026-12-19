import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, Search, X } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import {
  canRoleAccessAdminArea,
  type AdminAccessArea,
  type AdminRole,
  type AdminStatus,
} from "../../lib/admin/access";
import { fetchAdminJson } from "../../lib/admin/http";
import {
  QUICK_NAV_SEARCH_MIN_LENGTH,
  type QuickNavRecordHit,
} from "../../lib/operations/quickNavRecords";
import { taskCardTextFor } from "../../lib/operations/taskCardText";
import { clearDashboardQueueSearch } from "../../lib/operations/queueNavigation";
import { taskOverviewQueryOptions } from "../../lib/operations/taskOverviewQuery";
import { useAdminLanguage } from "./adminI18n";
import type { AdminNavigationGroup } from "./adminNav";
import { contentWorkspaceCopy } from "./content/contentWorkspaceCopy";
import { useAdminCopy } from "./i18n/copy";
import { PinnedViewsManager } from "./PinnedViewsManager";
import { pinnedViewsCopy } from "./pinnedViewsCopy";
import { buildSavedViewHref, clearSavedViewQuery, type SavedViewScreen } from "./savedViewCatalog";
import { usePinnedViews } from "./usePinnedViews";
import { cn } from "../../lib/utils";

type QuickAdmin = {
  authUserId: string;
  role: AdminRole;
  status: AdminStatus;
};

type QuickSection = "pending" | "pinned" | "recent" | "shortcut" | "page" | "record";

type QuickEntry = {
  id: string;
  label: string;
  meta: string;
  to: string;
  pendingCount?: number;
  section: QuickSection;
  pinScreen?: SavedViewScreen;
};

const QUICK_TASK_LIMIT = 8;
const RECENT_LIMIT = 5;
const RECENT_STORAGE_PREFIX = "hkscda.admin.quick-nav.recent";
const CONTENT_PAGE_IDS = new Set([
  "content",
  "adoption-information",
  "knowledge",
  "governance",
  "faq",
  "about-pages",
  "partner-logos",
]);

function includesQuery(value: string, query: string) {
  return value.toLocaleLowerCase().includes(query.toLocaleLowerCase());
}

export function AdminQuickNav({
  open,
  onOpenChange,
  groups,
  admin,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: AdminNavigationGroup[];
  admin: QuickAdmin | null;
}) {
  const navigate = useNavigate();
  const { copy, language } = useAdminLanguage();
  const contentCopy = useAdminCopy(contentWorkspaceCopy);
  const pinnedCopy = useAdminCopy(pinnedViewsCopy);
  const quickCopy = copy.layout.quickNav;
  const pinnedViews = usePinnedViews(admin?.role, admin?.authUserId);
  const inputId = useId();
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [recordQueryText, setRecordQueryText] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [managing, setManaging] = useState(false);
  const quickAdminId = admin?.authUserId ?? "";
  const hasAdmin = Boolean(admin);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const openRef = useRef(open);
  const onOpenChangeRef = useRef(onOpenChange);
  const managingRef = useRef(managing);
  openRef.current = open;
  onOpenChangeRef.current = onOpenChange;
  managingRef.current = managing;

  useEffect(() => {
    if (!quickAdminId) {
      setRecentIds([]);
      return;
    }
    if (!open) return;
    try {
      const raw = window.localStorage.getItem(`${RECENT_STORAGE_PREFIX}.${quickAdminId}`);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      setRecentIds(
        Array.isArray(parsed)
          ? parsed
              .filter((value): value is string => typeof value === "string")
              .slice(0, RECENT_LIMIT)
          : [],
      );
    } catch {
      setRecentIds([]);
    }
  }, [open, quickAdminId]);

  useLayoutEffect(() => {
    if (!hasAdmin) return;
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === "k") {
        event.preventDefault();
        onOpenChangeRef.current(!openRef.current);
        setQuery("");
        setActiveIndex(0);
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [hasAdmin]);

  useEffect(() => {
    if (!open) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      if (managingRef.current) {
        setManaging(false);
        requestAnimationFrame(() => inputRef.current?.focus());
      } else {
        setManaging(false);
        onOpenChangeRef.current(false);
        setQuery("");
        setActiveIndex(0);
      }
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [open]);

  useEffect(() => {
    if (!open) {
      setRecordQueryText("");
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < QUICK_NAV_SEARCH_MIN_LENGTH) {
      setRecordQueryText("");
      return;
    }
    const timer = window.setTimeout(() => setRecordQueryText(trimmed), 180);
    return () => window.clearTimeout(timer);
  }, [open, query]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (open || !managing) return;
    setManaging(false);
  }, [managing, open]);

  useEffect(() => {
    if (!managing) return;
    requestAnimationFrame(() =>
      panelRef.current?.querySelector<HTMLInputElement>("input")?.focus(),
    );
  }, [managing]);

  const tasksQuery = useQuery({
    ...taskOverviewQueryOptions(admin),
    enabled: open && admin?.status === "active",
  });
  const recordQuery = useQuery({
    queryKey: ["admin-quick-nav-records", quickAdminId, recordQueryText],
    queryFn: () =>
      fetchAdminJson<QuickNavRecordHit[]>(
        `/api/admin/quick-nav/search?q=${encodeURIComponent(recordQueryText)}`,
      ),
    enabled:
      open && admin?.status === "active" && recordQueryText.length >= QUICK_NAV_SEARCH_MIN_LENGTH,
    staleTime: 15_000,
  });

  const entries = useMemo<QuickEntry[]>(() => {
    const pending: QuickEntry[] =
      tasksQuery.data?.cards
        ?.slice()
        .filter((card) => card.metric.state === "ready" && card.metric.count > 0)
        .sort((left, right) =>
          left.metric.state === "ready" && right.metric.state === "ready"
            ? right.metric.count - left.metric.count
            : 0,
        )
        .slice(0, QUICK_TASK_LIMIT)
        .map((card) => {
          const text = taskCardTextFor(card, language);
          return {
            id: `task:${card.key}`,
            label: text.label,
            meta: quickCopy.pendingCount(card.metric.state === "ready" ? card.metric.count : 0),
            to: card.href,
            pendingCount: card.metric.state === "ready" ? card.metric.count : 0,
            section: "pending",
          };
        }) ?? [];
    const shortcuts: QuickEntry[] = [];
    const addShortcut = (area: AdminAccessArea, id: string, label: string, to: string) => {
      if (admin && canRoleAccessAdminArea(admin.role, area)) {
        shortcuts.push({
          id,
          label,
          meta: quickCopy.shortcutsHeading,
          to,
          section: "shortcut",
        });
      }
    };
    addShortcut(
      "animals",
      "shortcut-add-animal",
      quickCopy.shortcuts.addAnimal,
      "/admin/animals/new",
    );
    addShortcut(
      "manualIntake",
      "shortcut-manual-intake",
      quickCopy.shortcuts.manualIntake,
      "/admin/coordinator/intake",
    );
    addShortcut(
      "contentManagement",
      "shortcut-add-content",
      quickCopy.shortcuts.addContent,
      "/admin/content/new",
    );
    const contentEntries: QuickEntry[] =
      admin && canRoleAccessAdminArea(admin.role, "contentManagement")
        ? [
            {
              id: "content-pages",
              label: contentCopy.tabs.pages,
              meta: copy.navGroups.promotion,
              to: "/admin/content/pages",
              section: "page",
            },
            {
              id: "content-library",
              label: contentCopy.tabs.library,
              meta: copy.navGroups.promotion,
              to: "/admin/content/library",
              section: "page",
            },
            {
              id: "content-review",
              label: contentCopy.tabs.review,
              meta: copy.navGroups.promotion,
              to: "/admin/content?quality=expired",
              section: "page",
            },
          ]
        : [];
    const pages: QuickEntry[] = [
      {
        id: "task-overview",
        label: copy.layout.taskOverview,
        meta: quickCopy.taskMeta,
        to: "/admin/tasks",
        section: "page",
      },
      {
        id: "operations",
        label: copy.layout.actionCenter,
        meta: quickCopy.actionCenterMeta,
        to: "/admin/operations",
        section: "page",
      },
      ...contentEntries,
      ...groups.flatMap((group) =>
        group.items
          .filter((item) => !CONTENT_PAGE_IDS.has(item.id))
          .map((item) => ({
            id: item.id,
            label: copy.navItems[item.id],
            meta: copy.navGroups[group.id],
            to: item.to,
            section: "page" as const,
          })),
      ),
    ];
    const pinnedEntries: QuickEntry[] = pinnedViews.map((view) => ({
      id: `pin:${view.id}`,
      label: view.name ?? pinnedCopy.screens[view.screen],
      meta: view.isDefault
        ? `${pinnedCopy.defaultMeta} · ${pinnedCopy.screens[view.screen]}`
        : pinnedCopy.screens[view.screen],
      to: buildSavedViewHref(view.screen, view.preset),
      section: "pinned",
      pinScreen: view.screen,
    }));
    const knownEntries = [...shortcuts, ...pages];
    const recentEntries = recentIds.flatMap((id) => {
      const entry = knownEntries.find((candidate) => candidate.id === id);
      return entry ? [{ ...entry, section: "recent" as const }] : [];
    });
    return [...pending, ...pinnedEntries, ...recentEntries, ...shortcuts, ...pages];
  }, [
    admin,
    contentCopy,
    copy,
    groups,
    language,
    pinnedCopy,
    pinnedViews,
    quickCopy,
    recentIds,
    tasksQuery.data?.cards,
  ]);

  const trimmedQuery = query.trim();
  const localVisibleEntries = useMemo(
    () =>
      trimmedQuery
        ? entries.filter(
            (entry) =>
              includesQuery(entry.label, trimmedQuery) || includesQuery(entry.meta, trimmedQuery),
          )
        : entries,
    [entries, trimmedQuery],
  );
  const recordEntries = useMemo<QuickEntry[]>(() => {
    if (
      trimmedQuery.length < QUICK_NAV_SEARCH_MIN_LENGTH ||
      recordQueryText !== trimmedQuery ||
      !Array.isArray(recordQuery.data)
    ) {
      return [];
    }
    return recordQuery.data.map((record) => ({
      id: `record:${record.kind}:${record.id}`,
      label: record.label,
      meta: record.meta
        ? `${quickCopy.recordKinds[record.kind]} · ${record.meta}`
        : quickCopy.recordKinds[record.kind],
      to: record.href,
      section: "record",
    }));
  }, [quickCopy, recordQuery.data, recordQueryText, trimmedQuery]);
  const visibleEntries = useMemo(
    () => (trimmedQuery ? [...recordEntries, ...localVisibleEntries] : entries),
    [entries, localVisibleEntries, recordEntries, trimmedQuery],
  );

  useEffect(() => {
    setActiveIndex((current) =>
      visibleEntries.length === 0 ? 0 : Math.min(current, visibleEntries.length - 1),
    );
  }, [visibleEntries.length]);

  if (!open) return null;

  function close() {
    setManaging(false);
    onOpenChange(false);
    setQuery("");
    setActiveIndex(0);
  }

  function openEntry(entry: QuickEntry | undefined) {
    if (!entry) return;
    if (
      admin &&
      !entry.id.startsWith("task:") &&
      !entry.id.startsWith("pin:") &&
      !entry.id.startsWith("record:")
    ) {
      const next = [entry.id, ...recentIds.filter((id) => id !== entry.id)].slice(0, RECENT_LIMIT);
      try {
        window.localStorage.setItem(
          `${RECENT_STORAGE_PREFIX}.${admin.authUserId}`,
          JSON.stringify(next),
        );
      } catch {
        /* Local recents are optional. */
      }
      setRecentIds(next);
    }
    close();
    if (entry.pinScreen) {
      clearSavedViewQuery(entry.pinScreen);
      window.location.assign(entry.to);
    } else if (entry.id.startsWith("task:") && entry.to.startsWith("/admin")) {
      clearDashboardQueueSearch(entry.to);
      window.location.assign(entry.to);
    } else void navigate({ to: entry.to });
  }

  function onPanelKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      if (managing) {
        setManaging(false);
        requestAnimationFrame(() => inputRef.current?.focus());
      } else close();
      return;
    }
    if (event.key === "Tab" && panelRef.current) {
      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          "a[href], button:not([disabled]), input:not([disabled])",
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
      return;
    }
    if (managing) return;
    const isSearchInput = event.target === inputRef.current;
    if (isSearchInput && event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) => Math.min(current + 1, visibleEntries.length - 1));
      return;
    }
    if (isSearchInput && event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => Math.max(0, current - 1));
      return;
    }
    if (isSearchInput && event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      openEntry(visibleEntries[activeIndex]);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-black/45 px-3 pt-[10vh] backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        ref={panelRef}
        id="admin-quick-nav-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-xl overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-2xl"
        onKeyDown={onPanelKeyDown}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--color-border)] px-4 pb-3 pt-4">
          <div>
            <h2 id={titleId} className="text-base font-semibold text-[var(--color-panel)]">
              {quickCopy.title}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">{quickCopy.hint}</p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label={quickCopy.close}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[var(--color-text-muted)] hover:bg-[var(--color-surface-offset)] hover:text-[var(--color-text)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        {!managing && (
          <div className="border-b border-[var(--color-border)] p-3">
            <label htmlFor={inputId} className="sr-only">
              {quickCopy.placeholder}
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]"
                aria-hidden
              />
              <input
                ref={inputRef}
                id={inputId}
                type="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                placeholder={quickCopy.placeholder}
                autoComplete="off"
                className="min-h-11 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] pl-9 pr-3 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-highlight)]"
              />
            </div>
            {pinnedViews.length > 0 && (
              <div className="mt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setManaging(true)}
                  className="inline-flex min-h-11 items-center rounded-lg border border-[var(--color-border)] px-3 text-sm font-medium text-[var(--color-panel)] hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                >
                  {pinnedCopy.manage}
                </button>
              </div>
            )}
            {trimmedQuery.length >= QUICK_NAV_SEARCH_MIN_LENGTH && recordQuery.isFetching ? (
              <p role="status" className="mt-2 px-2 text-xs text-[var(--color-text-muted)]">
                {quickCopy.recordSearching}
              </p>
            ) : null}
            {/* admin-load-failure-ok: optional record search hint; pages and queues remain available */}
            {trimmedQuery.length >= QUICK_NAV_SEARCH_MIN_LENGTH && recordQuery.isError ? (
              <p role="status" className="mt-2 px-2 text-xs text-[var(--color-warning)]">
                {quickCopy.recordUnavailable}
              </p>
            ) : null}
          </div>
        )}
        <div className="max-h-[55vh] overflow-y-auto p-2">
          {managing && admin ? (
            <PinnedViewsManager
              actorId={admin.authUserId}
              views={pinnedViews}
              onDone={() => {
                setManaging(false);
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
            />
          ) : (
            <>
              {/* admin-load-failure-ok: optional pending-count hint; quick-jump page links still work */}
              {tasksQuery.isError ? (
                <p role="status" className="px-3 py-2 text-xs text-[var(--color-warning)]">
                  {quickCopy.pendingUnavailable}
                </p>
              ) : null}
              {visibleEntries.length === 0 &&
              !(trimmedQuery.length >= QUICK_NAV_SEARCH_MIN_LENGTH && recordQuery.isFetching) ? (
                <p className="px-3 py-8 text-center text-sm text-[var(--color-text-muted)]">
                  {quickCopy.noResults}
                </p>
              ) : (
                <ul aria-label={quickCopy.title} className="space-y-1">
                  {visibleEntries.map((entry, index) => {
                    const sectionHeading: Record<QuickSection, string> = {
                      pending: quickCopy.pendingHeading,
                      pinned: quickCopy.pinnedHeading,
                      recent: quickCopy.recentHeading,
                      shortcut: quickCopy.shortcutsHeading,
                      page: quickCopy.pagesHeading,
                      record: quickCopy.recordHeading,
                    };
                    const showHeading =
                      index === 0 || visibleEntries[index - 1].section !== entry.section;
                    return (
                      <li key={`${entry.section}:${entry.id}`}>
                        {showHeading ? (
                          <p className="px-2 pt-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                            {sectionHeading[entry.section]}
                          </p>
                        ) : null}
                        <a
                          href={entry.to}
                          aria-label={entry.label}
                          onClick={(event) => {
                            event.preventDefault();
                            openEntry(entry);
                          }}
                          onMouseEnter={() => setActiveIndex(index)}
                          className={cn(
                            "flex min-h-11 items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]",
                            index === activeIndex
                              ? "bg-[var(--color-primary-highlight)] text-[var(--color-primary)]"
                              : "text-[var(--color-panel)] hover:bg-[var(--color-surface-offset)]",
                          )}
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{entry.label}</span>
                            <span className="block truncate text-xs text-[var(--color-text-muted)]">
                              {entry.meta}
                            </span>
                          </span>
                          {entry.pendingCount ? (
                            <span className="shrink-0 rounded-full bg-[var(--color-warning-highlight)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--color-warning)]">
                              {entry.pendingCount}
                            </span>
                          ) : (
                            <ArrowRight
                              className="h-4 w-4 shrink-0 text-[var(--color-text-muted)]"
                              aria-hidden
                            />
                          )}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
