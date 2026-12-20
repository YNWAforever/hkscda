import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { FormEvent } from "react";

import { fetchAdminJson } from "../../../lib/admin/http";
import { adminErrorMessage } from "../../../lib/admin/session";
import { Button } from "../../ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../../ui/dialog";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy, useSharedAdminCopy } from "../i18n/copy";
import { sharedUiCopy } from "../sharedUiCopy";
import { reconcileDialogCopy } from "./copy";
import { paymentExceptionsCopy } from "./paymentExceptionsCopy";
import { paymentActionNeedsRefresh } from "./paymentsReconcileLogic";

type ReconcileDialogProps = {
  paymentId: string;
  supporterName: string;
  amountLabel: string;
  savedBankReference?: string | null;
  onReconciled: () => void;
  onFullyReconciled?: () => void;
  onClose: () => void;
  restoreFocus?: () => void;
};

export function ReconcileDialog({
  paymentId,
  supporterName,
  amountLabel,
  savedBankReference,
  onReconciled,
  onFullyReconciled,
  onClose,
  restoreFocus,
}: ReconcileDialogProps) {
  const copy = useAdminCopy(reconcileDialogCopy);
  const exceptions = useAdminCopy(paymentExceptionsCopy);
  const shared = useSharedAdminCopy(sharedUiCopy);
  const { language } = useAdminLanguage();
  const [bankReference, setBankReference] = useState("");
  const [deliveryJobId, setDeliveryJobId] = useState<string | null>(null);

  // A key or pointer event can arrive before the mutation observer renders its pending state.
  const requestInFlight = useRef(false);

  const trimmed = bankReference.trim();
  const canSubmit = trimmed.length >= 1 && trimmed.length <= 120;

  const mutation = useMutation({
    mutationFn: () =>
      fetchAdminJson<{ kind: string; deliveryJobId: string; deliveryStatus: string }>(
        `/api/admin/payments/${paymentId}/reconcile`,
        {
          method: "POST",
          body: JSON.stringify({ bankReference: trimmed }),
        },
      ),
    onSuccess: (result) => {
      setBankReference("");
      if (result.deliveryStatus === "complete") {
        onClose();
        onFullyReconciled?.();
      } else {
        setDeliveryJobId(result.deliveryJobId);
      }
      onReconciled();
    },
    onSettled: () => {
      requestInFlight.current = false;
    },
    // BUG-28: a 409 means someone else reconciled this payment, so the row is stale.
    onError: (error) => {
      if (paymentActionNeedsRefresh(error)) onReconciled();
    },
  });
  const retryDelivery = useMutation({
    mutationFn: () =>
      fetchAdminJson<{ deliveryStatus: string }>(
        `/api/admin/donations/delivery/${deliveryJobId}/retry`,
        { method: "POST" },
      ),
    onSuccess: (result) => {
      if (result.deliveryStatus === "complete") {
        onClose();
        onReconciled();
        onFullyReconciled?.();
      }
    },
    onSettled: () => {
      requestInFlight.current = false;
    },
  });

  const busy = mutation.isPending || retryDelivery.isPending;
  const canConfirm =
    canSubmit && !busy && !deliveryJobId && !paymentActionNeedsRefresh(mutation.error);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canConfirm || requestInFlight.current) return;
    requestInFlight.current = true;
    mutation.mutate();
  }

  return (
    <Dialog
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !requestInFlight.current && !busy) onClose();
      }}
    >
      <DialogContent
        closeLabel={shared.close}
        onEscapeKeyDown={(event) => {
          if (requestInFlight.current) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (requestInFlight.current) event.preventDefault();
        }}
        onCloseAutoFocus={
          restoreFocus
            ? (event) => {
                event.preventDefault();
                restoreFocus();
              }
            : undefined
        }
      >
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={handleSubmit}>
          <p className="text-sm text-[var(--color-text-muted)]">
            {supporterName} · {amountLabel}
          </p>
          {!deliveryJobId && <p className="text-sm">{exceptions.evidence}</p>}
          {savedBankReference && (
            <p className="break-all text-sm">{exceptions.existingReference(savedBankReference)}</p>
          )}
          <div className="grid gap-2">
            <Label htmlFor="reconcile-bank-reference">{copy.referenceLabel}</Label>
            <Input
              id="reconcile-bank-reference"
              disabled={busy || Boolean(deliveryJobId)}
              maxLength={120}
              value={bankReference}
              onChange={(event) => setBankReference(event.target.value)}
              placeholder={copy.referencePlaceholder}
              autoFocus
            />
          </div>
          {mutation.error && (
            <p role="alert" className="text-sm text-[var(--color-error)]">
              {adminErrorMessage(mutation.error, language)}
            </p>
          )}
          {deliveryJobId && (
            <p role="alert" className="text-sm text-[var(--color-error)]">
              {copy.deliveryWarning}
            </p>
          )}
          {retryDelivery.error && (
            <p role="alert" className="text-sm text-[var(--color-error)]">
              {adminErrorMessage(retryDelivery.error, language)}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                if (!requestInFlight.current) onClose();
              }}
            >
              {deliveryJobId ? copy.close : copy.cancel}
            </Button>
            {deliveryJobId && (
              <Button
                type="button"
                variant="outline"
                disabled={retryDelivery.isPending}
                onClick={() => {
                  if (requestInFlight.current) return;
                  requestInFlight.current = true;
                  retryDelivery.mutate();
                }}
              >
                {retryDelivery.isPending ? copy.processing : copy.retry}
              </Button>
            )}
            <Button type="submit" disabled={!canConfirm}>
              {mutation.isPending ? copy.processing : copy.confirm}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
