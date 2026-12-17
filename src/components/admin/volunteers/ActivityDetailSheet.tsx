import { volunteerAdminErrorMessage } from "../../../lib/volunteers/adminErrors";
import type { ReactNode } from "react";
import { useAdminLanguage } from "../adminI18n";
import { pickAdminCopy } from "../i18n/copy";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../../ui/sheet";
import { activityOperationCopy } from "./activityOperationCopy";
import type { ActivityDetail } from "./activityWorkspaceTypes";
import { volunteerFormatCopy } from "./volunteerFormatCopy";
import { LoadFailure } from "../LoadFailure";
import { Link } from "@tanstack/react-router";
import {
  activityRouterSearch,
  readActivityReturnState,
  type ActivityReturnState,
} from "./activityReturnState";

const button =
  "min-h-11 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm " +
  "cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]";

/** What the panel needs of the query that reads one activity. */
export type ActivityDetailQuery = {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  data: ActivityDetail | undefined;
  refetch: () => unknown;
};

/** The body of the activity panel: its details, registrations and operation history. */
export function ActivityDetailBody({
  detail,
  detailPage,
  historyPage,
  onDetailPage,
  onHistoryPage,
  onEdit,
  returnState,
  onRegistrationOpen,
  attendance,
  attendanceRecovery,
}: {
  detail: ActivityDetailQuery;
  detailPage: number;
  historyPage: number;
  onDetailPage: (page: number) => void;
  onHistoryPage: (page: number) => void;
  onEdit: (activity: ActivityDetail["activity"]) => void;
  returnState?: ActivityReturnState;
  onRegistrationOpen?: (id: string) => void;
  attendance?: ReactNode;
  attendanceRecovery?: ReactNode;
}) {
  const { language } = useAdminLanguage();
  const text = pickAdminCopy(activityOperationCopy, language).detail;
  const format = pickAdminCopy(volunteerFormatCopy, language);
  if (detail.isPending)
    return (
      <>
        {attendanceRecovery}
        <p role="status">{text.loading}</p>
      </>
    );
  if (detail.isError)
    return (
      <div className="space-y-4">
        {attendanceRecovery}
        <LoadFailure
          error={detail.error}
          onRetry={() => void detail.refetch()}
          title={volunteerAdminErrorMessage(detail.error, language) ?? undefined}
          retryLabel={text.retry}
        />
      </div>
    );
  if (!detail.data) return attendanceRecovery ?? null;
  const { activity, registrations, total, history, history_total } = detail.data;
  const approved = detail.data.rosterCapacity?.approved;
  const inline = Boolean(
    attendance &&
    detail.data.attendance_contract === 1 &&
    registrations.every((row) => row.updated_at && row.participant_count && row.attendance_actions),
  );
  return (
    <div className="space-y-4">
      <p>
        {format.sessionTime(activity.starts_at)} · {activity.location}
      </p>
      <h3 id="activity-roster-heading" tabIndex={-1} className="font-bold">
        {text.registrations(total)}
      </h3>
      <div className="rounded-md border border-[var(--color-border)] p-3 text-sm">
        {approved === undefined ? (
          <>
            <p>{text.capacityUnavailable}</p>
            <button
              className="min-h-11 underline"
              type="button"
              onClick={() => void detail.refetch()}
            >
              {text.retry}
            </button>
          </>
        ) : (
          <p>
            {text.rosterCapacity(
              format.number(approved),
              format.number(activity.capacity),
              format.number(Math.max(0, activity.capacity - approved)),
            )}
          </p>
        )}
      </div>
      {attendance}
      {!inline &&
        registrations.map((r) => (
          <p id={`registration-${r.id}`} tabIndex={-1} key={r.id}>
            <Link
              to="/admin/volunteers/registrations/$id"
              params={{ id: r.id }}
              onClick={() => onRegistrationOpen?.(r.id)}
              search={
                {
                  ...activityRouterSearch(
                    returnState ?? readActivityReturnState(new URLSearchParams()),
                  ),
                  return_from: returnState?.from ?? "activities",
                } as never
              }
              className="inline-flex min-h-11 items-center underline"
            >
              {text.registrationLine(
                r.contact_name,
                text.registrationStatus(r.status),
                text.attendanceStatus(r.attendance_status),
              )}
              {" · "}
              {text.openRegistration}
            </Link>
          </p>
        ))}
      {(total > 25 || detailPage > 1) && (
        <div className="flex flex-wrap gap-2">
          <button
            className={button}
            disabled={detailPage === 1}
            onClick={() => onDetailPage(detailPage - 1)}
          >
            {text.previousRegistrations}
          </button>
          <button
            className={button}
            disabled={detailPage * 25 >= total}
            onClick={() => onDetailPage(detailPage + 1)}
          >
            {text.nextRegistrations}
          </button>
        </div>
      )}
      <details className="border-t border-[var(--color-border)]">
        <summary className="min-h-11 cursor-pointer content-center font-semibold">
          {text.sessionDetails}
        </summary>
        {activity.description && <p className="mb-2">{activity.description}</p>}
        <button className={button} onClick={() => onEdit(activity)}>
          {text.edit}
        </button>
      </details>
      <details className="border-t border-[var(--color-border)]">
        <summary className="min-h-11 cursor-pointer content-center font-semibold">
          {text.history(history_total)}
        </summary>
        {history.map((h) => (
          <p key={h.id}>
            {text.historyLine(format.sessionTime(h.created_at), text.historyAction(h.action))}
          </p>
        ))}
        {(history_total > 25 || historyPage > 1) && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              className={button}
              disabled={historyPage === 1}
              onClick={() => onHistoryPage(historyPage - 1)}
            >
              {text.previousHistory}
            </button>
            <span>{text.historyPage(historyPage)}</span>
            <button
              className={button}
              disabled={historyPage * 25 >= history_total}
              onClick={() => onHistoryPage(historyPage + 1)}
            >
              {text.nextHistory}
            </button>
          </div>
        )}
      </details>
    </div>
  );
}

/** The side panel that opens on one activity. Closing it keeps the filters and the page. */
export function ActivityDetailSheet({
  open,
  onClose,
  detail,
  ...body
}: {
  open: boolean;
  onClose: () => void;
  detail: ActivityDetailQuery;
  detailPage: number;
  historyPage: number;
  onDetailPage: (page: number) => void;
  onHistoryPage: (page: number) => void;
  onEdit: (activity: ActivityDetail["activity"]) => void;
  returnState?: ActivityReturnState;
  onRegistrationOpen?: (id: string) => void;
  attendance?: ReactNode;
  attendanceRecovery?: ReactNode;
}) {
  const { language } = useAdminLanguage();
  const text = pickAdminCopy(activityOperationCopy, language).detail;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>{detail.data?.activity.title ?? text.fallbackTitle}</SheetTitle>
          <SheetDescription>{text.description}</SheetDescription>
        </SheetHeader>
        <ActivityDetailBody detail={detail} {...body} />
      </SheetContent>
    </Sheet>
  );
}
