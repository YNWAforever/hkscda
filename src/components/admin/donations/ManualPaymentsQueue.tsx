import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchAdminJson } from "../../../lib/admin/http";
import {
  PAYMENT_RECONCILE_PAGE_SIZE,
  type AdminPaymentListResult,
  type AdminPaymentRow,
} from "../../../lib/donations/adminPayments";
import { Button } from "../../ui/button";
import { LoadFailure } from "../LoadFailure";
import { TablePager } from "../TablePager";
import { FOCUS_CURRENT_ITEM_ID, FocusCompletion } from "../FocusCompletion";
import { useAdminCopy } from "../i18n/copy";
import { donationFormatCopy } from "./formatCopy";
import { paymentExceptionsCopy } from "./paymentExceptionsCopy";
import { useAdminPageCopy } from "../adminPageCopy";
import { backlogCopy } from "../content/backlogCopy";

export function ManualPaymentsQueue({
  actorUserId,
  onReview,
  focus,
}: {
  actorUserId: string;
  onReview: (payment: AdminPaymentRow, trigger: HTMLButtonElement) => void;
  focus?: {
    skipped: readonly string[];
    onSkip: (paymentId: string) => void;
    onRestart: () => void;
    completion?: { message: string; completedId: string; viewHref?: string } | null;
    backHref?: string;
  };
}) {
  const [page, setPage] = useState(1);
  const copy = useAdminCopy(paymentExceptionsCopy);
  const focusCopy = useAdminCopy(backlogCopy).payments;
  const format = useAdminCopy(donationFormatCopy);
  const { pageCopy } = useAdminPageCopy();
  const size = PAYMENT_RECONCILE_PAGE_SIZE;
  const query = useQuery({
    queryKey: ["admin-payments", "manual-exceptions", actorUserId, page],
    queryFn: ({ signal }) =>
      fetchAdminJson<Pick<AdminPaymentListResult, "payments" | "total">>(
        `/api/admin/payments?exception=manual&page=${page}&pageSize=${size}`,
        { signal },
        actorUserId,
      ),
  });
  const lastPage = query.data ? Math.max(1, Math.ceil(query.data.total / size)) : null;
  useEffect(() => {
    if (lastPage !== null && page > lastPage && !query.isFetching && !query.isError)
      setPage(lastPage);
  }, [lastPage, page, query.isFetching, query.isError]);

  if (query.isError)
    return <LoadFailure error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return <p role="status">{pageCopy.common.loading}</p>;
  const { payments, total } = query.data;
  if (focus) {
    const nextPayment = payments.find((payment) => !focus.skipped.includes(payment.id)) ?? null;
    const hasNextItem = Boolean(
      focus.completion && nextPayment && nextPayment.id !== focus.completion.completedId,
    );
    return (
      <section aria-label={copy.manual} className="space-y-3">
        <a href="/admin/tasks" className="inline-flex min-h-11 items-center underline">
          {focusCopy.dashboard}
        </a>
        <h2 className="text-xl font-semibold text-[var(--color-panel)]">{focusCopy.title}</h2>
        <p className="text-sm text-[var(--color-text-muted)]">{focusCopy.intro}</p>
        {focus.completion && (
          <FocusCompletion
            message={focus.completion.message}
            focusKey={focus.completion.completedId}
            nextTargetId={FOCUS_CURRENT_ITEM_ID}
            onNext={hasNextItem ? () => undefined : undefined}
            backHref={focus.backHref}
            viewHref={focus.completion.viewHref}
          />
        )}
        {nextPayment ? (
          <article
            id={hasNextItem ? FOCUS_CURRENT_ITEM_ID : undefined}
            tabIndex={hasNextItem ? -1 : undefined}
            className="space-y-3 rounded-lg border border-[var(--color-border)] p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
          >
            <p role="status" className="text-sm text-[var(--color-text-muted)]">
              {focusCopy.remaining(Math.max(0, total - focus.skipped.length))}
            </p>
            <div className="min-w-0 break-words">
              <p className="font-medium">{nextPayment.donation.supporter.name}</p>
              <p className="text-sm">
                {format.money(nextPayment.amount_cents)} · {nextPayment.provider.toUpperCase()} ·{" "}
                {format.timestamp(nextPayment.created_at)}
              </p>
              {nextPayment.provider_ref && (
                <p className="break-all text-sm">{nextPayment.provider_ref}</p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                type="button"
                aria-haspopup="dialog"
                disabled={query.isFetching}
                onClick={(event) => onReview(nextPayment, event.currentTarget)}
              >
                {copy.review}
              </Button>
              <Button
                variant="outline"
                type="button"
                disabled={query.isFetching}
                onClick={() => focus.onSkip(nextPayment.id)}
              >
                {focusCopy.skip}
              </Button>
              {focus.skipped.length > 0 && (
                <Button variant="outline" type="button" onClick={focus.onRestart}>
                  {focusCopy.restart}
                </Button>
              )}
            </div>
          </article>
        ) : (
          <div className="space-y-3">
            <p role="status">
              {total > payments.length ||
              (payments.length > 0 &&
                payments.every((payment) => focus.skipped.includes(payment.id)))
                ? focusCopy.pageSkipped
                : focusCopy.empty}
            </p>
            {focus.skipped.length > 0 && (
              <Button variant="outline" type="button" onClick={focus.onRestart}>
                {focusCopy.restart}
              </Button>
            )}
          </div>
        )}
        <TablePager
          page={page}
          pageSize={size}
          total={total}
          onPageChange={setPage}
          busy={query.isFetching}
          label={copy.manual}
        />
        <a
          href="/admin/payments?view=exceptions"
          className="inline-flex min-h-11 items-center underline"
        >
          {focusCopy.openAll}
        </a>
      </section>
    );
  }
  return (
    <section aria-label={copy.manual} className="space-y-3">
      {total === 0 && <p role="status">{copy.manualEmpty}</p>}
      <ul className="space-y-2">
        {payments.map((payment) => (
          <li
            key={payment.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] p-3"
          >
            <div className="min-w-0 break-words">
              <p className="font-medium">{payment.donation.supporter.name}</p>
              <p className="text-sm">
                {format.money(payment.amount_cents)} · {payment.provider.toUpperCase()} ·{" "}
                {format.timestamp(payment.created_at)}
              </p>
              {payment.provider_ref && <p className="break-all text-sm">{payment.provider_ref}</p>}
            </div>
            <Button
              variant="outline"
              type="button"
              aria-haspopup="dialog"
              disabled={query.isFetching}
              onClick={(event) => onReview(payment, event.currentTarget)}
            >
              {copy.review}
            </Button>
          </li>
        ))}
      </ul>
      <TablePager
        page={page}
        pageSize={size}
        total={total}
        onPageChange={setPage}
        busy={query.isFetching}
        label={copy.manual}
      />
    </section>
  );
}
