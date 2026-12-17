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
import { useAdminCopy } from "../i18n/copy";
import { donationFormatCopy } from "./formatCopy";
import { paymentExceptionsCopy } from "./paymentExceptionsCopy";
import { useAdminPageCopy } from "../adminPageCopy";

export function ManualPaymentsQueue({
  actorUserId,
  onReview,
}: {
  actorUserId: string;
  onReview: (payment: AdminPaymentRow, trigger: HTMLButtonElement) => void;
}) {
  const [page, setPage] = useState(1);
  const copy = useAdminCopy(paymentExceptionsCopy);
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
