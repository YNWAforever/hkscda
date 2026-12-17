import { useState } from "react";
import type { BankStatementDryRunResult } from "../../../lib/donations/bankStatementDryRun";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog";
import { useAdminCopy, useSharedAdminCopy } from "../i18n/copy";
import { sharedUiCopy } from "../sharedUiCopy";
import { TablePager } from "../TablePager";
import { donationFormatCopy } from "./formatCopy";
import { paymentExceptionsCopy } from "./paymentExceptionsCopy";

type Transfer = BankStatementDryRunResult["rows"][number];
const pageSize = 25;

export function UnmatchedTransferQueue({ rows }: { rows: Transfer[] }) {
  const copy = useAdminCopy(paymentExceptionsCopy);
  const shared = useSharedAdminCopy(sharedUiCopy);
  const format = useAdminCopy(donationFormatCopy);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<{ row: Transfer; trigger: HTMLButtonElement } | null>(
    null,
  );
  const start = (page - 1) * pageSize;
  const amountAndDate = (row: Transfer) =>
    `${row.amountCents === null ? "—" : format.money(row.amountCents)} · ${format.day(row.receivedOn)}`;
  return (
    <section aria-label={copy.transfers} className="space-y-3">
      {rows.length === 0 && <p role="status">{copy.transferEmpty}</p>}
      <ul className="space-y-2">
        {rows.slice(start, start + pageSize).map((row) => (
          <li
            key={row.ordinal}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] p-3"
          >
            <div className="min-w-0">
              <p className="break-all font-medium">{row.bankReference}</p>
              <p className="text-sm">{amountAndDate(row)}</p>
            </div>
            <Button
              type="button"
              variant="outline"
              aria-haspopup="dialog"
              onClick={(event) => setSelected({ row, trigger: event.currentTarget })}
            >
              {copy.transferReview}
            </Button>
          </li>
        ))}
      </ul>
      <TablePager
        page={page}
        pageSize={pageSize}
        total={rows.length}
        label={copy.transfers}
        onPageChange={setPage}
      />
      {selected && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setSelected(null);
          }}
        >
          <DialogContent
            closeLabel={shared.close}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              selected.trigger.focus();
            }}
          >
            <DialogHeader>
              <DialogTitle>{copy.transferReview}</DialogTitle>
              <DialogDescription>{copy.transferNext}</DialogDescription>
            </DialogHeader>
            <p className="break-all font-medium">{selected.row.bankReference}</p>
            <p>{amountAndDate(selected.row)}</p>
            {selected.row.paymentHint && (
              <p className="break-all text-sm">{selected.row.paymentHint}</p>
            )}
            <p role="status">{copy.unmatched}</p>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
