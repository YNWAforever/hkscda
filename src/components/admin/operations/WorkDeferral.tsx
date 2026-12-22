import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { fetchAdminJson } from "../../../lib/admin/http";
import {
  DEFERRAL_REASON_MAX_LENGTH,
  FOLLOWUP_DEFERRAL_MAX_DAYS,
  deferralTimestampForDate,
  hongKongDatePlusDays,
  isDeferralDateAllowed,
  type DeferralReturnReason,
} from "../../../lib/operations/followupDeferral";
import type {
  PersonalCollection,
  PersonalDeferredFollowupItem,
  PersonalFollowupItem,
  PersonalReturnedFollowupItem,
} from "../../../lib/operations/personalWork.server";
import type { WorkDeferralResult } from "../../../lib/operations/workDeferral";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog";
import { Textarea } from "../../ui/textarea";
import { FocusCompletion } from "../FocusCompletion";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy } from "../i18n/copy";
import { formatAdminDateTime } from "../i18n/format";
import { useAdminPageCopy } from "../adminPageCopy";
import { followupDeferralCopy } from "./followupDeferralCopy";
import { personalWorkCopy } from "./personalWorkCopy";

type DeferralCopy = (typeof followupDeferralCopy)["en"];

export type DeferralCompletion =
  | { kind: "deferred"; itemId: string; title: string; deferredUntil: string }
  | { kind: "restored"; itemId: string; title: string };

export type WorkDeferralController = {
  dialogItem: PersonalFollowupItem | null;
  completion: DeferralCompletion | null;
  announcedReturns: PersonalReturnedFollowupItem[];
  submitting: boolean;
  restoringId?: string | null;
  completionError: string | null;
  openDialog: (item: PersonalFollowupItem) => void;
  closeDialog: () => void;
  submitDefer: (date: string, reason: string) => Promise<void>;
  restore: (
    item: { id: string; title: string },
    context: "completion" | "list",
  ) => Promise<boolean>;
  dismissCompletion: () => void;
  dismissReturn: (itemId: string) => Promise<boolean>;
};

function errorStatus(error: unknown) {
  if (!error || typeof error !== "object" || !("status" in error)) return null;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : null;
}

export function deferralErrorText(
  error: unknown,
  copy: DeferralCopy,
  fallback: string,
  invalidFallback: string = copy.invalid,
) {
  const status = errorStatus(error);
  if (status === 403) return copy.accessDenied;
  if (status === 400) return invalidFallback;
  return fallback;
}

function returnNoticeKey(item: PersonalReturnedFollowupItem) {
  return `${item.id}:${item.deferredUntil}:${item.returnReason}`;
}

function returnedStorageKey(actorId: string) {
  return `hkscda-admin-returned-deferrals:${actorId}`;
}

function readSeenReturnKeys(actorId: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(returnedStorageKey(actorId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === "string").slice(-100)
      : [];
  } catch {
    return [];
  }
}

function writeSeenReturnKeys(actorId: string, keys: string[]) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(returnedStorageKey(actorId), JSON.stringify(keys.slice(-100)));
  } catch {
    // Session storage is only a duplicate-announcement guard.
  }
}

export function useWorkDeferralController(
  actorId: string,
  returnedFollowups: PersonalCollection<PersonalReturnedFollowupItem>,
): WorkDeferralController {
  const copy = useAdminCopy(followupDeferralCopy);
  const queryClient = useQueryClient();
  const [dialogItem, setDialogItem] = useState<PersonalFollowupItem | null>(null);
  const [completion, setCompletion] = useState<DeferralCompletion | null>(null);
  const [completionError, setCompletionError] = useState<string | null>(null);
  const [announcedReturns, setAnnouncedReturns] = useState<PersonalReturnedFollowupItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const announcedForActor = useRef(actorId);
  const busyRef = useRef(false);
  const triggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const actorChanged = announcedForActor.current !== actorId;
    if (actorChanged) {
      announcedForActor.current = actorId;
      setAnnouncedReturns([]);
      setCompletion(null);
      setCompletionError(null);
      setDialogItem(null);
    }
    if (!actorId || returnedFollowups.state !== "ready") return;
    const seen = new Set(readSeenReturnKeys(actorId));
    const fresh = returnedFollowups.items.filter((item) => !seen.has(returnNoticeKey(item)));
    if (fresh.length === 0) return;
    for (const item of fresh) seen.add(returnNoticeKey(item));
    writeSeenReturnKeys(actorId, [...seen]);
    setAnnouncedReturns((previous) => {
      const base = actorChanged ? [] : previous;
      const existing = new Set(base.map(returnNoticeKey));
      return [...base, ...fresh.filter((item) => !existing.has(returnNoticeKey(item)))];
    });
  }, [actorId, returnedFollowups]);

  function invalidateToday() {
    void queryClient.invalidateQueries({ queryKey: ["admin-task-overview"] });
  }

  async function submitDefer(date: string, reason: string) {
    if (!dialogItem || busyRef.current) return;
    const until = deferralTimestampForDate(date);
    if (!until) throw new Error("invalid_date");
    busyRef.current = true;
    setSubmitting(true);
    try {
      await fetchAdminJson<WorkDeferralResult>(
        "/api/admin/work-deferral",
        {
          method: "POST",
          body: JSON.stringify({
            action: "defer",
            itemId: dialogItem.id,
            until,
            reason,
          }),
        },
        actorId,
      );
      setCompletion({
        kind: "deferred",
        itemId: dialogItem.id,
        title: dialogItem.title,
        deferredUntil: until,
      });
      setCompletionError(null);
      setDialogItem(null);
      invalidateToday();
    } finally {
      busyRef.current = false;
      setSubmitting(false);
    }
  }

  async function restore(item: { id: string; title: string }, context: "completion" | "list") {
    if (busyRef.current) return false;
    busyRef.current = true;
    setSubmitting(true);
    setRestoringId(item.id);
    setCompletionError(null);
    try {
      await fetchAdminJson<WorkDeferralResult>(
        "/api/admin/work-deferral",
        {
          method: "POST",
          body: JSON.stringify({ action: "restore", itemId: item.id }),
        },
        actorId,
      );
      setCompletion({ kind: "restored", itemId: item.id, title: item.title });
      setCompletionError(null);
      invalidateToday();
      return true;
    } catch (error) {
      if (context === "completion") {
        setCompletionError(deferralErrorText(error, copy, copy.restoreFailed, copy.restoreFailed));
      }
      return false;
    } finally {
      busyRef.current = false;
      setRestoringId(null);
      setSubmitting(false);
    }
  }

  async function dismissReturn(itemId: string) {
    if (busyRef.current) return false;
    busyRef.current = true;
    setSubmitting(true);
    try {
      await fetchAdminJson<WorkDeferralResult>(
        "/api/admin/work-deferral",
        {
          method: "POST",
          body: JSON.stringify({ action: "restore", itemId }),
        },
        actorId,
      );
      setAnnouncedReturns((items) => items.filter((item) => item.id !== itemId));
      invalidateToday();
      return true;
    } catch {
      return false;
    } finally {
      busyRef.current = false;
      setSubmitting(false);
    }
  }

  return {
    dialogItem,
    completion,
    announcedReturns,
    submitting,
    restoringId,
    completionError,
    openDialog(item) {
      if (busyRef.current) return;
      if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
        triggerRef.current = document.activeElement;
      }
      setDialogItem(item);
      setCompletionError(null);
    },
    closeDialog() {
      if (busyRef.current) return;
      setDialogItem(null);
      const trigger = triggerRef.current;
      if (typeof window !== "undefined") {
        window.requestAnimationFrame(() => {
          if (trigger?.isConnected) trigger.focus();
        });
      }
    },
    submitDefer,
    restore,
    dismissCompletion() {
      setCompletion(null);
      setCompletionError(null);
      window.requestAnimationFrame(() => document.getElementById("my-work-heading")?.focus());
    },
    dismissReturn,
  };
}

export function DeferReminderDialog({
  item,
  submitting,
  onClose,
  onSubmit,
}: {
  item: PersonalFollowupItem;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (date: string, reason: string) => Promise<void>;
}) {
  const copy = useAdminCopy(followupDeferralCopy);
  const [baseDate] = useState(() => new Date());
  const [date, setDate] = useState(() => hongKongDatePlusDays(3, baseDate));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const minDate = hongKongDatePlusDays(1, baseDate);
  const maxDate = hongKongDatePlusDays(FOLLOWUP_DEFERRAL_MAX_DAYS, baseDate);
  const allowed = isDeferralDateAllowed(date, baseDate);
  const saving = busy || submitting;
  const canSubmit = allowed && reason.trim().length > 0 && !saving;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError("");
    try {
      await onSubmit(date, reason.trim());
    } catch (cause) {
      setError(deferralErrorText(cause, copy, copy.saveFailed));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent
        closeLabel={copy.cancel}
        className="max-h-[90dvh] w-[calc(100%-1rem)] max-w-lg overflow-y-auto p-4 [overflow-wrap:anywhere] sm:p-6"
      >
        <DialogHeader>
          <DialogTitle>{copy.dialogTitle}</DialogTitle>
          <DialogDescription>{copy.dialogDescription}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="min-w-0 space-y-4">
          <p className="text-sm font-medium text-[var(--color-panel)]">{item.title}</p>
          <fieldset className="min-w-0 space-y-2">
            <legend className="text-sm font-medium">{copy.returnDate}</legend>
            <div className="flex flex-wrap gap-2">
              {[
                [1, copy.presets.oneDay],
                [3, copy.presets.threeDays],
                [7, copy.presets.oneWeek],
              ].map(([days, label]) => {
                const presetDate = hongKongDatePlusDays(Number(days), baseDate);
                const selected = date === presetDate;
                return (
                  <Button
                    key={days}
                    type="button"
                    size="sm"
                    className="min-h-11 flex-1"
                    variant={selected ? "default" : "outline"}
                    aria-pressed={selected}
                    disabled={saving}
                    onClick={() => setDate(presetDate)}
                  >
                    {label}
                  </Button>
                );
              })}
            </div>
            <label className="block text-sm">
              <span className="font-medium">{copy.dateLabel}</span>
              <input
                type="date"
                aria-label={copy.dateLabel}
                aria-describedby="deferral-date-hint"
                aria-invalid={!allowed}
                min={minDate}
                max={maxDate}
                required
                disabled={saving}
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              />
            </label>
            <p id="deferral-date-hint" className="text-xs text-[var(--color-text-muted)]">
              {copy.dateHint}
            </p>
          </fieldset>
          <div className="space-y-1">
            <label htmlFor="deferral-reason" className="text-sm font-medium">
              {copy.reasonLabel}
            </label>
            {/* required-reason: admin_work_deferral.set */}
            <Textarea
              id="deferral-reason"
              required
              value={reason}
              maxLength={DEFERRAL_REASON_MAX_LENGTH}
              disabled={saving}
              placeholder={copy.reasonPlaceholder}
              aria-describedby="deferral-reason-hint"
              onChange={(event) => setReason(event.target.value)}
            />
            <p id="deferral-reason-hint" className="text-xs text-[var(--color-text-muted)]">
              {copy.reasonHint}
            </p>
          </div>
          {error ? (
            <p role="alert" className="text-sm text-[var(--color-error)]">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={saving}
              onClick={onClose}
            >
              {copy.cancel}
            </Button>
            <Button type="submit" className="min-h-11" disabled={!canSubmit}>
              {saving ? copy.saving : copy.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeferredReminders({
  collection,
  onRestore,
  busy = false,
  restoringId,
}: {
  collection: PersonalCollection<PersonalDeferredFollowupItem>;
  onRestore: (item: PersonalDeferredFollowupItem) => Promise<boolean>;
  busy?: boolean;
  restoringId?: string | null;
}) {
  const copy = useAdminCopy(followupDeferralCopy);
  const personalCopy = useAdminCopy(personalWorkCopy);
  const { pageCopy } = useAdminPageCopy();
  const { language } = useAdminLanguage();
  const [error, setError] = useState("");

  if (collection.state === "unavailable") {
    return (
      <p role="alert" className="text-sm text-[var(--color-warning)]">
        {copy.deferredUnavailable}
      </p>
    );
  }
  if (collection.count === 0) return null;

  async function restore(item: PersonalDeferredFollowupItem) {
    setError("");
    const ok = await onRestore(item);
    if (!ok) setError(copy.restoreFailed);
  }

  return (
    <details className="group rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-semibold text-[var(--color-panel)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
        {copy.deferredHeading(collection.count)}
        <ChevronDown size={18} aria-hidden="true" className="shrink-0 group-open:rotate-180" />
      </summary>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-[var(--color-error)]">
          {error}
        </p>
      ) : null}
      <ul className="mt-2 divide-y divide-[var(--color-border)]">
        {collection.items.map((item) => {
          const priority = item.priority
            ? (pageCopy.priority[item.priority as keyof typeof pageCopy.priority] ?? item.priority)
            : null;
          const details = [
            priority,
            item.dueAt ? personalCopy.due(formatAdminDateTime(item.dueAt, language)) : null,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <a
                  href={item.href}
                  className="font-medium text-[var(--color-panel)] underline-offset-4 hover:underline"
                >
                  {item.title}
                </a>
                {details ? (
                  <p className="text-xs text-[var(--color-text-muted)]">{details}</p>
                ) : null}
                <p className="text-xs text-[var(--color-text-muted)]">
                  {copy.deferredUntil(formatAdminDateTime(item.deferredUntil, language))}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={busy}
                onClick={() => void restore(item)}
              >
                {restoringId === item.id ? copy.restoring : copy.restoreNow}
              </Button>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

export function ReturnedReminderNotices({
  items,
  onDismiss,
  busy = false,
}: {
  items: PersonalReturnedFollowupItem[];
  onDismiss: (itemId: string) => Promise<boolean>;
  busy?: boolean;
}) {
  const copy = useAdminCopy(followupDeferralCopy);
  const [dismissingId, setDismissingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  if (items.length === 0) return null;

  async function dismiss(itemId: string) {
    setDismissingId(itemId);
    setError("");
    const ok = await onDismiss(itemId);
    if (!ok) setError(copy.restoreFailed);
    setDismissingId(null);
  }

  return (
    <div
      role="status"
      className="space-y-2 rounded-lg border border-[var(--color-warning)] bg-[var(--color-warning-highlight)] p-3 text-sm"
    >
      {error ? (
        <p role="alert" className="text-[var(--color-error)]">
          {error}
        </p>
      ) : null}
      <ul className="space-y-2">
        {items.map((item) => {
          const reason = copy.returnReasons[item.returnReason as DeferralReturnReason];
          return (
            <li
              key={returnNoticeKey(item)}
              className="flex flex-wrap items-center justify-between gap-2"
            >
              <span>
                {item.title ? copy.returnedTitle(item.title, reason) : copy.returnedGeneric(reason)}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-11"
                disabled={busy}
                onClick={() => void dismiss(item.id)}
              >
                {dismissingId === item.id ? copy.dismissing : copy.dismiss}
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function DeferralCompletionBar({ controller }: { controller: WorkDeferralController }) {
  const copy = useAdminCopy(followupDeferralCopy);
  const { language } = useAdminLanguage();
  const completion = controller.completion;
  if (!completion) return null;
  return (
    <div className="space-y-1">
      <FocusCompletion
        message={
          completion.kind === "deferred"
            ? copy.deferredMessage(formatAdminDateTime(completion.deferredUntil, language))
            : copy.restoredMessage(completion.title)
        }
        detail={completion.kind === "deferred" ? copy.deferredDetail : copy.restoredDetail}
        focusKey={`${completion.kind}:${completion.itemId}`}
        nextLabel={controller.restoringId === completion.itemId ? copy.restoring : copy.restoreNow}
        nextDisabled={controller.submitting}
        onNext={
          completion.kind === "deferred"
            ? () =>
                void controller.restore(
                  { id: completion.itemId, title: completion.title },
                  "completion",
                )
            : undefined
        }
        backLabel={copy.backToToday}
        onBack={controller.dismissCompletion}
      />
      {controller.completionError ? (
        <p role="alert" className="text-sm text-[var(--color-error)]">
          {controller.completionError}
        </p>
      ) : null}
    </div>
  );
}
