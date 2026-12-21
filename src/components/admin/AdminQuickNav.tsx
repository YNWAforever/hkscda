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
import { clearRecordListSelections } from "../../lib/admin/recordListContext";
import {
  QUICK_NAV_SEARCH_MIN_LENGTH,
  type QuickNavRecordHit,
} from "../../lib/operations/quickNavRecords";
import { selectTaskDefinitions } from "../../lib/operations/taskCatalog";
import { taskCardText } from "../../lib/operations/taskCardText";
import { clearDashboardQueueSearch } from "../../lib/operations/queueNavigation";
import { taskOverviewQueryOptions } from "../../lib/operations/taskOverviewQuery";
import { useAdminLanguage } from "./adminI18n";
import type { AdminNavigationGroup } from "./adminNav";
import { contentWorkspaceCopy } from "./content/contentWorkspaceCopy";
import { useAdminCopy } from "./i18n/copy";
import { PinnedViewsManager } from "./PinnedViewsManager";
import { pinnedViewsCopy } from "./pinnedViewsCopy";
import { quickNavAliasesCopy } from "./quickNavAliasesCopy";
import {
  groupQuickNavEntries,
  matchesQuickNavQuery,
  QUICK_NAV_SECTION_ORDER,
  type QuickNavEntry,
  type QuickNavSection,
} from "./quickNavModel";
import { buildSavedViewHref, clearSavedViewQuery } from "./savedViewCatalog";
import { settingsDestinationsForRole } from "./setup/settingsCatalog";
import { setupHealthCopy } from "./setup/setupHealthCopy";
import { usePinnedViews } from "./usePinnedViews";
import { volunteerWorkspaceCopy } from "./volunteerWorkspaceCopy";
import { cn } from "../../lib/utils";

type QuickAdmin = {
  authUserId: string;
  role: AdminRole;
  status: AdminStatus;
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
const SETTINGS_NAV_ITEM_IDS = new Set([
  "setup",
  "access-management",
  "payment-methods",
  "coordinator-statuses",
  "volunteer-settings",
  "faq",
  "about-pages",
  "adoption-information",
  "knowledge",
  "governance",
  "partner-logos",
]);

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
  const aliases = useAdminCopy(quickNavAliasesCopy);
  const setupCopy = useAdminCopy(setupHealthCopy);
  const volunteerCopy = useAdminCopy(volunteerWorkspaceCopy);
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

  const trimmedQuery = query.trim();
  const entries = useMemo<QuickNavEntry[]>(() => {
    if (!admin) return [];
    const sectionHeading: Record<QuickNavSection, string> = {
      do_next: quickCopy.doNextHeading,
      review: quickCopy.reviewHeading,
      settings: quickCopy.settingsHeading,
      saved: quickCopy.savedHeading,
      record: quickCopy.recordHeading,
    };
    const taskCards = new Map(
      (tasksQuery.data?.cards ?? []).map((card) => [card.key, card] as const),
    );
    const taskEntries: QuickNavEntry[] = selectTaskDefinitions(admin.role)
      .map((definition) => {
        const card = taskCards.get(definition.key);
        const metric = card?.metric;
        const ready = metric?.state === "ready";
        const count = ready ? metric.count : null;
        const text = taskCardText(definition.key, language);
        return {
          id: `task:${definition.key}`,
          label: text.label,
          meta: count !== null ? quickCopy.pendingCount(count) : quickCopy.countUnavailable,
          to: card?.href ?? definition.href,
          ...(count !== null ? { pendingCount: count } : {}),
          section: "do_next" as const,
          keywords: [...aliases.tasks[definition.key], text.guidance, sectionHeading.do_next],
          showWhenEmpty: count !== null && count > 0,
        };
      })
      .sort((left, right) => (right.pendingCount ?? -1) - (left.pendingCount ?? -1));
    const limitedTaskEntries = trimmedQuery ? taskEntries : taskEntries.slice(0, QUICK_TASK_LIMIT);

    const shortcutEntries: QuickNavEntry[] = [];
    const addShortcut = (
      area: AdminAccessArea,
      key: "add-animal" | "manual-intake" | "add-content",
      id: string,
      label: string,
      to: string,
    ) => {
      if (!canRoleAccessAdminArea(admin.role, area)) return;
      shortcutEntries.push({
        id,
        label,
        meta: quickCopy.shortcutsHeading,
        to,
        section: "do_next",
        keywords: [...aliases.shortcuts[key], quickCopy.shortcutsHeading, sectionHeading.do_next],
        showWhenEmpty: true,
      });
    };
    addShortcut(
      "animals",
      "add-animal",
      "shortcut-add-animal",
      quickCopy.shortcuts.addAnimal,
      "/admin/animals/new",
    );
    addShortcut(
      "manualIntake",
      "manual-intake",
      "shortcut-manual-intake",
      quickCopy.shortcuts.manualIntake,
      "/admin/coordinator/intake",
    );
    addShortcut(
      "contentManagement",
      "add-content",
      "shortcut-add-content",
      quickCopy.shortcuts.addContent,
      "/admin/content/new",
    );
    const coreEntries: QuickNavEntry[] = [
      {
        id: "task-overview",
        label: copy.layout.taskOverview,
        meta: quickCopy.taskMeta,
        to: "/admin/tasks",
        section: "do_next",
        keywords: [
          ...(aliases.pages["task-overview"] ?? []),
          quickCopy.taskMeta,
          sectionHeading.do_next,
        ],
        showWhenEmpty: true,
      },
      {
        id: "operations",
        label: copy.layout.actionCenter,
        meta: quickCopy.actionCenterMeta,
        to: "/admin/operations",
        section: "do_next",
        keywords: [...(aliases.pages.operations ?? []), quickCopy.actionCenterMeta],
        showWhenEmpty: true,
      },
    ];

    const contentEntries: QuickNavEntry[] = canRoleAccessAdminArea(admin.role, "contentManagement")
      ? [
          {
            id: "content-pages",
            label: contentCopy.tabs.pages,
            meta: copy.navGroups.promotion,
            to: "/admin/content/pages",
            section: "review",
            keywords: [
              ...(aliases.pages["content-pages"] ?? []),
              copy.navGroups.promotion,
              sectionHeading.review,
            ],
            showWhenEmpty: true,
          },
          {
            id: "content-library",
            label: contentCopy.tabs.library,
            meta: copy.navGroups.promotion,
            to: "/admin/content/library",
            section: "review",
            keywords: [
              ...(aliases.pages["content-library"] ?? []),
              copy.navGroups.promotion,
              sectionHeading.review,
            ],
            showWhenEmpty: true,
          },
          {
            id: "content-site",
            label: contentCopy.tabs.site,
            meta: copy.navGroups.promotion,
            to: "/admin/content/site",
            section: "review",
            keywords: [
              ...(aliases.pages["content-site"] ?? []),
              copy.navGroups.promotion,
              sectionHeading.review,
            ],
            showWhenEmpty: true,
          },
          {
            id: "content-review",
            label: contentCopy.tabs.review,
            meta: copy.navGroups.promotion,
            to: "/admin/content?quality=expired",
            section: "review",
            keywords: [
              ...(aliases.pages["content-review"] ?? []),
              copy.navGroups.promotion,
              sectionHeading.review,
            ],
            showWhenEmpty: true,
          },
        ]
      : [];
    const reviewEntries: QuickNavEntry[] = [
      ...contentEntries,
      ...groups.flatMap((group) =>
        group.items
          .filter((item) => !CONTENT_PAGE_IDS.has(item.id) && !SETTINGS_NAV_ITEM_IDS.has(item.id))
          .map((item) => ({
            id: item.id,
            label: copy.navItems[item.id],
            meta: copy.navGroups[group.id],
            to: item.to,
            section: "review" as const,
            keywords: [
              ...(aliases.pages[item.id] ?? []),
              copy.navGroups[group.id],
              sectionHeading.review,
            ],
            showWhenEmpty: true,
          })),
      ),
    ];

    const settingsEntries: QuickNavEntry[] = [
      {
        id: "setup",
        label: copy.navItems.setup,
        meta: copy.navGroups.system,
        to: "/admin/setup",
        section: "settings",
        keywords: [
          ...(aliases.settings.setup ?? []),
          setupCopy.settings.description,
          sectionHeading.settings,
        ],
        showWhenEmpty: true,
      },
      ...settingsDestinationsForRole(admin.role).map((destination) => {
        const label =
          destination.label.source === "nav"
            ? copy.navItems[destination.label.id]
            : volunteerCopy.pages[destination.label.id].label;
        return {
          id: destination.id,
          label,
          meta: setupCopy.settings.groups[destination.group],
          to: destination.to,
          section: "settings" as const,
          keywords: [
            ...(aliases.settings[destination.id] ?? []),
            setupCopy.settings.descriptions[destination.id],
            setupCopy.settings.groups[destination.group],
            sectionHeading.settings,
          ],
          showWhenEmpty: true,
        };
      }),
    ];
    const savedEntries: QuickNavEntry[] = pinnedViews.map((view) => ({
      id: `pin:${view.id}`,
      label: view.name ?? pinnedCopy.screens[view.screen],
      meta: view.isDefault
        ? `${pinnedCopy.defaultMeta} · ${pinnedCopy.screens[view.screen]}`
        : pinnedCopy.screens[view.screen],
      to: buildSavedViewHref(view.screen, view.preset),
      section: "saved",
      pinScreen: view.screen,
      keywords: [pinnedCopy.screens[view.screen], sectionHeading.saved],
      showWhenEmpty: true,
    }));

    const allEntries = [
      ...limitedTaskEntries,
      ...coreEntries,
      ...shortcutEntries,
      ...reviewEntries,
      ...settingsEntries,
      ...savedEntries,
    ];
    const recentIndex = new Map(recentIds.map((id, index) => [id, index]));
    return QUICK_NAV_SECTION_ORDER.flatMap((section) =>
      allEntries
        .filter((entry) => entry.section === section)
        .map((entry) =>
          recentIndex.has(entry.id)
            ? {
                ...entry,
                recent: true,
                keywords: [...(entry.keywords ?? []), quickCopy.recentHeading],
              }
            : entry,
        )
        .sort((left, right) => {
          const leftIndex = recentIndex.get(left.id);
          const rightIndex = recentIndex.get(right.id);
          if (leftIndex === undefined && rightIndex === undefined) return 0;
          if (leftIndex === undefined) return 1;
          if (rightIndex === undefined) return -1;
          return leftIndex - rightIndex;
        }),
    );
  }, [
    admin,
    aliases,
    contentCopy,
    copy,
    groups,
    language,
    pinnedCopy,
    pinnedViews,
    quickCopy,
    recentIds,
    setupCopy,
    tasksQuery.data?.cards,
    trimmedQuery,
    volunteerCopy,
  ]);

  const localVisibleEntries = useMemo(
    () =>
      trimmedQuery
        ? entries.filter((entry) => matchesQuickNavQuery(entry, trimmedQuery))
        : entries.filter((entry) => entry.showWhenEmpty !== false),
    [entries, trimmedQuery],
  );
  const recordEntries = useMemo<QuickNavEntry[]>(() => {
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
    () => (trimmedQuery ? [...localVisibleEntries, ...recordEntries] : localVisibleEntries),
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

  function openEntry(entry: QuickNavEntry | undefined) {
    if (!entry) return;
    if (entry.id.startsWith("record:")) clearRecordListSelections();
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

  const sectionHeading: Record<QuickNavSection, string> = {
    do_next: quickCopy.doNextHeading,
    review: quickCopy.reviewHeading,
    settings: quickCopy.settingsHeading,
    saved: quickCopy.savedHeading,
    record: quickCopy.recordHeading,
  };
  const sectionGroups = groupQuickNavEntries(visibleEntries);
  const entryIndex = new Map<string, number>(
    visibleEntries.map((entry, index) => [`${entry.section}:${entry.id}`, index]),
  );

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
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[var(--color-text-muted)] hover:bg-[var(--color-surface-offset)] hover:text-[var(--color-text)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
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
                <div className="space-y-2">
                  {sectionGroups.map((group) => {
                    const headingId = `${titleId}-section-${group.section}`;
                    return (
                      <section key={group.section} aria-labelledby={headingId}>
                        <h3
                          id={headingId}
                          className="px-2 pt-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]"
                        >
                          {sectionHeading[group.section]}
                        </h3>
                        <ul aria-label={sectionHeading[group.section]} className="space-y-1">
                          {group.entries.map((entry) => {
                            const key = `${entry.section}:${entry.id}`;
                            const index = entryIndex.get(key) ?? 0;
                            return (
                              <li key={key}>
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
                                    <span className="block truncate font-medium">
                                      {entry.label}
                                    </span>
                                    <span className="flex min-w-0 items-center gap-1 text-xs text-[var(--color-text-muted)]">
                                      {entry.recent ? (
                                        <>
                                          <span className="shrink-0 font-medium text-[var(--color-primary)]">
                                            {quickCopy.recentHeading}
                                          </span>
                                          <span aria-hidden>·</span>
                                        </>
                                      ) : null}
                                      <span className="truncate">{entry.meta}</span>
                                    </span>
                                  </span>
                                  {entry.pendingCount !== undefined ? (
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
                      </section>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
