import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "../../ui/button";
import { adminIdentityQueryOptions } from "../../../lib/admin/pageAccess";
import type { AdminIdentity } from "../../../lib/admin/access";
import { donationMethods } from "../../../lib/donations/contracts";
import type {
  PaymentPublicConfig,
  PaymentPublicConfigMethod,
} from "../../../lib/paymentPublicConfig/types";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy } from "../i18n/copy";
import { localizedText } from "../i18n/localizedText";
import { LoadFailure } from "../LoadFailure";
import { cmsStateCopy } from "./cmsStateCopy";
import { paymentMethodsCopy } from "./paymentMethodsCopy";
import {
  canPublish,
  preparedByActor,
  createPaymentMethodConfig,
  createPaymentMethodPublishAttempt,
  emptyPaymentMethodDraftForm,
  fetchPaymentMethodConfigs,
  mutatePaymentMethodConfig,
  needsPaymentInstructionDetails,
  nextPaymentMethodSortOrder,
  paymentMethodDraftFormForConfig,
  paymentMethodDraftInput,
  paymentMethodSaveFailure,
  paymentMethodSaveFailureText,
  validatePaymentMethodForm,
  PAYMENT_METHOD_LABEL_MAX,
  PAYMENT_METHOD_SORT_ORDER_MAX,
  type PaymentMethodDraftForm,
  type PaymentMethodField,
  type PaymentMethodFieldErrors,
  type PaymentMethodSaveFailure,
} from "./paymentMethodsLogic";

const QUERY_KEY = ["payment-methods"] as const;
const QUERY_STALE_TIME_MS = 60_000;

type ViewProps = {
  identity: AdminIdentity | undefined;
  configs: PaymentPublicConfig[];
  errorMessage?: string;
  /** Confirmation of the last create or save, cleared when another action starts. */
  notice?: string;
  pending: boolean;
  /** The create/edit draft form, or `null` when no form is open. */
  form?: PaymentMethodDraftForm | null;
  fieldErrors?: PaymentMethodFieldErrors | null;
  onSubmit: (config: PaymentPublicConfig) => void;
  onWithdraw: (config: PaymentPublicConfig) => void;
  onPublish: (config: PaymentPublicConfig) => void;
  onStartCreate?: () => void;
  onStartEdit?: (config: PaymentPublicConfig) => void;
  onChangeForm?: (patch: Partial<PaymentMethodDraftForm>) => void;
  onCancelForm?: () => void;
  onSaveForm?: () => void;
};

export function PaymentMethodsManagementView({
  identity,
  configs,
  errorMessage,
  notice,
  pending,
  form,
  fieldErrors,
  onSubmit,
  onWithdraw,
  onPublish,
  onStartCreate,
  onStartEdit,
  onChangeForm,
  onCancelForm,
  onSaveForm,
}: ViewProps) {
  const copy = useAdminCopy(paymentMethodsCopy);
  const states = useAdminCopy(cmsStateCopy);
  const { language } = useAdminLanguage();

  const fieldError = (field: PaymentMethodField) => {
    const code = fieldErrors?.[field];
    return code ? copy.fieldErrors[code] : null;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-xl font-bold">{copy.title}</h1>
        {onStartCreate ? (
          <Button type="button" onClick={onStartCreate} disabled={pending}>
            {copy.add}
          </Button>
        ) : null}
      </div>
      {notice ? <p role="status">{notice}</p> : null}
      {errorMessage ? (
        <p
          role="alert"
          className="rounded-md bg-[var(--color-error-highlight)] p-3 text-sm text-[var(--color-error)]"
        >
          {errorMessage}
        </p>
      ) : null}

      {form ? (
        <form
          className="space-y-4 rounded-md border border-[var(--color-border)] p-4"
          onSubmit={(event) => {
            event.preventDefault();
            onSaveForm?.();
          }}
        >
          <h2 className="text-lg font-bold">
            {form.mode === "edit" ? copy.form.editTitle : copy.form.newTitle}
          </h2>
          {form.mode === "edit" && form.expectedVersion != null ? (
            <p className="text-sm text-[var(--color-text-muted)]">
              {copy.review.version(form.expectedVersion)}
            </p>
          ) : null}
          <fieldset disabled={pending} className="space-y-4">
            <label className="block text-sm">
              {copy.form.method}
              <select
                className="mt-1 w-full border border-[var(--color-border)] p-2"
                value={form.method}
                onChange={(event) =>
                  onChangeForm?.({ method: event.target.value as PaymentPublicConfigMethod })
                }
              >
                {donationMethods.map((method) => (
                  <option key={method} value={method}>
                    {copy.method(method)}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap gap-4">
              <label className="block text-sm">
                {copy.form.displayLabelZh}
                <input
                  className="mt-1 block w-64 border border-[var(--color-border)] p-2"
                  value={form.displayLabelZh}
                  maxLength={PAYMENT_METHOD_LABEL_MAX}
                  onChange={(event) => onChangeForm?.({ displayLabelZh: event.target.value })}
                />
                {fieldError("displayLabelZh") ? (
                  <span className="mt-1 block text-xs text-[var(--color-error)]">
                    {fieldError("displayLabelZh")}
                  </span>
                ) : null}
              </label>
              <label className="block text-sm">
                {copy.form.displayLabelEn}
                <input
                  className="mt-1 block w-64 border border-[var(--color-border)] p-2"
                  value={form.displayLabelEn}
                  maxLength={PAYMENT_METHOD_LABEL_MAX}
                  onChange={(event) => onChangeForm?.({ displayLabelEn: event.target.value })}
                />
                {fieldError("displayLabelEn") ? (
                  <span className="mt-1 block text-xs text-[var(--color-error)]">
                    {fieldError("displayLabelEn")}
                  </span>
                ) : null}
              </label>
            </div>
            <div className="flex flex-wrap gap-4">
              <label className="block text-sm">
                {copy.form.payableTo}
                <input
                  className="mt-1 block w-64 border border-[var(--color-border)] p-2"
                  value={form.payableTo}
                  onChange={(event) => onChangeForm?.({ payableTo: event.target.value })}
                />
                {fieldError("payableTo") ? (
                  <span className="mt-1 block text-xs text-[var(--color-error)]">
                    {fieldError("payableTo")}
                  </span>
                ) : null}
              </label>
              <label className="block text-sm">
                {copy.form.identifier}
                <input
                  className="mt-1 block w-64 border border-[var(--color-border)] p-2"
                  value={form.identifier}
                  onChange={(event) => onChangeForm?.({ identifier: event.target.value })}
                />
                {fieldError("identifier") ? (
                  <span className="mt-1 block text-xs text-[var(--color-error)]">
                    {fieldError("identifier")}
                  </span>
                ) : null}
              </label>
            </div>
            <p className="text-xs text-[var(--color-text-muted)]">{copy.form.detailsHint}</p>
            <div className="flex flex-wrap items-center gap-4">
              <label className="block text-sm">
                {copy.form.sortOrder}
                <input
                  className="mt-1 block w-28 border border-[var(--color-border)] p-2"
                  type="number"
                  min={0}
                  max={PAYMENT_METHOD_SORT_ORDER_MAX}
                  value={form.sortOrder}
                  onChange={(event) => onChangeForm?.({ sortOrder: Number(event.target.value) })}
                />
                {fieldError("sortOrder") ? (
                  <span className="mt-1 block text-xs text-[var(--color-error)]">
                    {fieldError("sortOrder")}
                  </span>
                ) : null}
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.isPubliclyVisible}
                  onChange={(event) => onChangeForm?.({ isPubliclyVisible: event.target.checked })}
                />
                {copy.form.isPubliclyVisible}
              </label>
            </div>
          </fieldset>
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? copy.form.saving : copy.form.save}
            </Button>
            <Button type="button" variant="secondary" onClick={() => onCancelForm?.()}>
              {copy.form.cancel}
            </Button>
          </div>
        </form>
      ) : null}

      {configs.length === 0 ? (
        <p className="p-3 text-sm text-[var(--color-text-muted)]">{copy.empty}</p>
      ) : null}
      <ul className="divide-y divide-[var(--color-border)] rounded-md border border-[var(--color-border)]">
        {configs.map((config) => {
          const blockedBySameActor =
            config.state === "in_review" &&
            identity != null &&
            preparedByActor(config, identity.id);
          const publishHint = blockedBySameActor
            ? copy.needsAnotherApprover
            : identity?.role === "staff"
              ? copy.needsPublishingRole
              : null;
          const needsDetails = needsPaymentInstructionDetails(config.method);
          const missingDetails =
            needsDetails &&
            (!config.details.payableTo?.trim() || !config.details.identifier?.trim());
          return (
            <li key={config.id} className="flex flex-wrap items-start justify-between gap-4 p-3">
              <div className="min-w-0 space-y-2">
                <div>
                  <span className="font-bold">
                    {localizedText(config.displayLabelZh, config.displayLabelEn, language)}
                  </span>{" "}
                  <span className="text-[var(--color-text-muted)]">
                    ({copy.method(config.method)})
                  </span>{" "}
                  <span className="text-xs text-[var(--color-text-muted)]">
                    {states[config.state]}
                  </span>{" "}
                  {/* The version this row would be approved at, as one readable phrase. */}
                  <span className="text-xs text-[var(--color-text-muted)]">
                    {copy.review.version(config.version)}
                  </span>
                  {config.isPubliclyVisible ? null : (
                    <span className="ml-2 text-xs text-[var(--color-text-muted)]">
                      {copy.notPublic}
                    </span>
                  )}
                </div>
                {/* Everything publish would make public, so an approver can read it first. */}
                <dl className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
                  <div className="flex gap-1">
                    <dt className="text-[var(--color-text-muted)]">{copy.review.zhLabel}:</dt>
                    <dd>{config.displayLabelZh || copy.review.notSet}</dd>
                  </div>
                  <div className="flex gap-1">
                    <dt className="text-[var(--color-text-muted)]">{copy.review.enLabel}:</dt>
                    <dd>{config.displayLabelEn || copy.review.notSet}</dd>
                  </div>
                  <div className="flex gap-1">
                    <dt className="text-[var(--color-text-muted)]">{copy.review.payableTo}:</dt>
                    <dd>{config.details.payableTo?.trim() || copy.review.notSet}</dd>
                  </div>
                  <div className="flex gap-1">
                    <dt className="text-[var(--color-text-muted)]">{copy.review.identifier}:</dt>
                    <dd>{config.details.identifier?.trim() || copy.review.notSet}</dd>
                  </div>
                  <div className="flex gap-1">
                    <dt className="text-[var(--color-text-muted)]">
                      {copy.review.visibilityLabel}:
                    </dt>
                    <dd>{config.isPubliclyVisible ? copy.review.visible : copy.review.hidden}</dd>
                  </div>
                </dl>
                {missingDetails ? (
                  <p className="text-xs text-[var(--color-error)]">
                    {copy.review.missingInstructions}
                  </p>
                ) : null}
              </div>
              <div className="flex items-start gap-2">
                {config.state === "draft" && onStartEdit ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => onStartEdit(config)}
                    disabled={pending}
                  >
                    {copy.review.edit}
                  </Button>
                ) : null}
                {config.state === "draft" ? (
                  <Button type="button" onClick={() => onSubmit(config)} disabled={pending}>
                    {copy.submit}
                  </Button>
                ) : null}
                {config.state === "in_review" && identity ? (
                  <>
                    <Button
                      type="button"
                      onClick={() => onWithdraw(config)}
                      variant="outline"
                      disabled={pending}
                    >
                      {copy.withdraw}
                    </Button>
                    <div className="flex flex-col items-end gap-1">
                      <Button
                        type="button"
                        onClick={() => onPublish(config)}
                        disabled={
                          pending ||
                          !canPublish({
                            config,
                            currentActorAdminUserId: identity.id,
                            currentActorRole: identity.role,
                          })
                        }
                        aria-describedby={publishHint ? `publish-hint-${config.id}` : undefined}
                      >
                        {copy.approveAndPublish}
                      </Button>
                      {publishHint ? (
                        <p
                          id={`publish-hint-${config.id}`}
                          className="text-xs text-[var(--color-text-muted)]"
                        >
                          {publishHint}
                        </p>
                      ) : null}
                    </div>
                  </>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function PaymentMethodsManagement() {
  const copy = useAdminCopy(paymentMethodsCopy);
  const { language } = useAdminLanguage();
  const queryClient = useQueryClient();
  const identityQuery = useQuery(adminIdentityQueryOptions());
  const listQuery = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => fetchPaymentMethodConfigs({ pageSize: 50 }),
    staleTime: QUERY_STALE_TIME_MS,
  });
  const [failure, setFailure] = useState<PaymentMethodSaveFailure | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState<PaymentMethodDraftForm | null>(null);
  const [fieldErrors, setFieldErrors] = useState<PaymentMethodFieldErrors | null>(null);

  const configs = listQuery.data?.items ?? [];
  const loadError = listQuery.error ?? identityQuery.error;
  const failureMessage = failure
    ? paymentMethodSaveFailureText(failure, copy.errors, language)
    : undefined;

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  }

  function clearFeedback() {
    setFailure(undefined);
    setNotice(undefined);
    setFieldErrors(null);
  }

  function handleStartCreate() {
    clearFeedback();
    setForm(emptyPaymentMethodDraftForm(nextPaymentMethodSortOrder(configs)));
  }

  function handleStartEdit(config: PaymentPublicConfig) {
    clearFeedback();
    setForm(paymentMethodDraftFormForConfig(config));
  }

  function handleChangeForm(patch: Partial<PaymentMethodDraftForm>) {
    setForm((current) => (current ? { ...current, ...patch } : current));
    setFieldErrors((current) => {
      if (!current) return current;
      const next = { ...current };
      for (const key of Object.keys(patch)) delete next[key as PaymentMethodField];
      return Object.keys(next).length > 0 ? next : null;
    });
  }

  async function handleSaveForm() {
    if (!form || pending) return;
    clearFeedback();
    const errors = validatePaymentMethodForm(form);
    if (errors) {
      setFieldErrors(errors);
      return;
    }
    setPending(true);
    try {
      const input = paymentMethodDraftInput(form);
      if (form.mode === "edit" && form.id && form.expectedVersion) {
        await mutatePaymentMethodConfig(form.id, "save", {
          ...input,
          expectedVersion: form.expectedVersion,
        });
        setNotice(copy.form.savedDraft);
      } else {
        await createPaymentMethodConfig(input);
        setNotice(copy.form.createdDraft);
      }
      setForm(null);
      await refresh();
    } catch (error) {
      const saveFailure = paymentMethodSaveFailure(error);
      setFailure(saveFailure);
      if (saveFailure.code === "conflict") {
        // The row changed underneath this draft. Keep the form and everything typed in it: closing
        // it would throw away corrections the staff member has just made. Refreshing shows the
        // stored row and its version next to the conflict message, and the message says to reload
        // before saving again, so nothing is written over someone else's change unseen.
        await refresh();
      }
    } finally {
      setPending(false);
    }
  }

  async function handleSubmit(config: PaymentPublicConfig) {
    clearFeedback();
    setPending(true);
    try {
      await mutatePaymentMethodConfig(config.id, "submit", { expectedVersion: config.version });
      await refresh();
    } catch (error) {
      setFailure(paymentMethodSaveFailure(error));
    } finally {
      setPending(false);
    }
  }

  async function handlePublish(config: PaymentPublicConfig) {
    clearFeedback();
    setPending(true);
    try {
      const attempt = createPaymentMethodPublishAttempt(config.version);
      await mutatePaymentMethodConfig(config.id, "publish", attempt.payload);
      await refresh();
    } catch (error) {
      setFailure(paymentMethodSaveFailure(error));
    } finally {
      setPending(false);
    }
  }

  async function handleWithdraw(config: PaymentPublicConfig) {
    clearFeedback();
    setPending(true);
    try {
      await mutatePaymentMethodConfig(config.id, "withdraw", { expectedVersion: config.version });
      await refresh();
    } catch (error) {
      setFailure(paymentMethodSaveFailure(error));
    } finally {
      setPending(false);
    }
  }

  if (listQuery.isLoading || identityQuery.isLoading) {
    return (
      <div className="space-y-6">
        <h1 className="text-xl font-bold">{copy.title}</h1>
        <p>{copy.loading}</p>
      </div>
    );
  }

  // A failed load is shown as a failure on its own: the list below it would only be empty
  // because nothing was read.
  if (loadError) {
    return (
      <div className="space-y-6">
        <h1 className="text-xl font-bold">{copy.title}</h1>
        <LoadFailure
          error={loadError}
          onRetry={() => {
            void listQuery.refetch();
            void identityQuery.refetch();
          }}
          title={copy.errors.load_failed}
        />
      </div>
    );
  }

  return (
    <PaymentMethodsManagementView
      identity={identityQuery.data?.admin}
      configs={configs}
      errorMessage={failureMessage}
      notice={notice}
      pending={pending}
      form={form}
      fieldErrors={fieldErrors}
      onSubmit={handleSubmit}
      onWithdraw={handleWithdraw}
      onPublish={handlePublish}
      onStartCreate={handleStartCreate}
      onStartEdit={handleStartEdit}
      onChangeForm={handleChangeForm}
      onCancelForm={() => setForm(null)}
      onSaveForm={() => void handleSaveForm()}
    />
  );
}
