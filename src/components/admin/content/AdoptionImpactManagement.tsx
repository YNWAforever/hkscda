import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { fetchAdminJson } from "../../../lib/admin/http";
import type {
  AdoptionImpactMonth,
  AdoptionImpactValue,
  AdoptionImpactWindow,
} from "../../../lib/adoptionImpact/types";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy } from "../i18n/copy";
import { formatAdminMonth } from "../i18n/format";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { ConfirmActionDialog } from "../ConfirmActionDialog";
import { LoadFailure, type ViewLoadFailure } from "../LoadFailure";
import { adoptionImpactCopy } from "./adoptionImpactCopy";
import { AdoptionImpactImport } from "./AdoptionImpactImport";

export const ADOPTION_IMPACT_QUERY_KEY = ["admin-adoption-impact"] as const;

type Copy = (typeof adoptionImpactCopy)["zh"];

function messageFor(error: unknown, copy: Copy): string {
  const status =
    error && typeof error === "object" && "status" in error
      ? Number((error as { status?: unknown }).status)
      : null;
  if (status === 409) return copy.conflict;
  if (status === 422) return copy.window;
  if (status === 403) return copy.forbidden;
  return copy.error;
}

export function AdoptionImpactManagement() {
  const copy = useAdminCopy(adoptionImpactCopy);
  const { language } = useAdminLanguage();
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ADOPTION_IMPACT_QUERY_KEY,
    queryFn: () => fetchAdminJson<AdoptionImpactWindow>("/api/admin/adoption-impact"),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ADOPTION_IMPACT_QUERY_KEY });

  const save = useMutation({
    mutationFn: (input: { month: string; count: number; expectedVersion: number }) =>
      fetchAdminJson<AdoptionImpactValue>("/api/admin/adoption-impact", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: async (value) => {
      setActionError(null);
      setNotice(copy.saved(formatAdminMonth(value.month, language)));
      await refresh();
    },
    onError: (error) => {
      setNotice(null);
      setActionError(messageFor(error, copy));
    },
  });
  const clear = useMutation({
    mutationFn: (input: { month: string; expectedVersion: number }) =>
      fetchAdminJson<AdoptionImpactValue>("/api/admin/adoption-impact", {
        method: "DELETE",
        body: JSON.stringify(input),
      }),
    onSuccess: async (value) => {
      setActionError(null);
      setNotice(copy.saved(formatAdminMonth(value.month, language)));
      await refresh();
    },
    onError: (error) => {
      setNotice(null);
      setActionError(messageFor(error, copy));
    },
  });

  const pendingMonth = save.isPending
    ? (save.variables?.month ?? null)
    : clear.isPending
      ? (clear.variables?.month ?? null)
      : null;

  const saveMonth = async (month: string, count: number, expectedVersion: number) => {
    try {
      await save.mutateAsync({ month, count, expectedVersion });
    } catch {
      // The container's role=alert already carries the localized message.
    }
  };

  const clearMonth = async (month: string, expectedVersion: number) => {
    try {
      await clear.mutateAsync({ month, expectedVersion });
    } catch (error) {
      const message = messageFor(error, copy);
      setActionError(message);
      // ConfirmActionDialog keeps itself open and shows the rejection's text.
      throw new Error(message);
    }
  };

  return (
    <AdoptionImpactManagementView
      data={query.data}
      loading={query.isLoading}
      loadFailure={query.error ? { error: query.error, onRetry: () => void query.refetch() } : null}
      pendingMonth={pendingMonth}
      notice={notice}
      error={actionError}
      importPanel={<AdoptionImpactImport onImported={refresh} />}
      onSave={(month, count, expectedVersion) => void saveMonth(month, count, expectedVersion)}
      onClear={clearMonth}
      onReload={() => {
        setActionError(null);
        setNotice(null);
        void refresh();
      }}
    />
  );
}

type ViewProps = {
  data?: AdoptionImpactWindow;
  loading?: boolean;
  loadFailure?: ViewLoadFailure | null;
  pendingMonth?: string | null;
  notice?: string | null;
  error?: string | null;
  importPanel?: React.ReactNode;
  onSave: (month: string, count: number, expectedVersion: number) => void;
  onClear: (month: string, expectedVersion: number) => Promise<void>;
  onReload: () => void;
};

export function AdoptionImpactManagementView({
  data,
  loading = false,
  loadFailure = null,
  pendingMonth = null,
  notice = null,
  error = null,
  importPanel,
  onSave,
  onClear,
  onReload,
}: ViewProps) {
  const copy = useAdminCopy(adoptionImpactCopy);
  const { language } = useAdminLanguage();

  return (
    <div className="space-y-6 p-6">
      <div>
        <p className="text-sm font-semibold text-[var(--color-primary)]">{copy.eyebrow}</p>
        <h1 className="mt-1 text-2xl font-bold text-[var(--color-panel)]">{copy.title}</h1>
        <p className="text-sm text-[var(--color-text-muted)]">{copy.intro}</p>
      </div>
      {importPanel}

      {loadFailure ? (
        <LoadFailure
          error={loadFailure.error}
          onRetry={loadFailure.onRetry}
          title={loadFailure.heading ?? undefined}
        />
      ) : null}
      {loading ? <p aria-live="polite">{copy.loading}</p> : null}

      {notice ? (
        <p role="status" className="text-sm text-[var(--color-success)]">
          {notice}
        </p>
      ) : null}
      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-md border border-[var(--color-error)] px-3 py-2 text-sm text-[var(--color-error)]"
        >
          <span>{error}</span>
          <Button type="button" size="sm" variant="outline" onClick={onReload}>
            {copy.reload}
          </Button>
        </div>
      ) : null}

      {data && !loading && !loadFailure ? (
        <>
          <div className="hidden gap-3 border-b border-[var(--color-border)] px-3 py-2 text-xs font-semibold text-[var(--color-text-muted)] sm:grid sm:grid-cols-[1fr_1.2fr_auto]">
            <span>{copy.columns.month}</span>
            <span>{copy.columns.manual}</span>
            <span>{copy.columns.actions}</span>
          </div>
          <ul className="divide-y divide-[var(--color-border)]">
            {data.months.map((month) => (
              <ImpactMonthRow
                key={`${month.month}-${month.manual?.version ?? 0}`}
                month={month}
                language={language}
                busy={pendingMonth !== null}
                pending={pendingMonth === month.month}
                onSave={onSave}
                onClear={onClear}
                copy={copy}
              />
            ))}
          </ul>
          <p className="text-sm text-[var(--color-text-muted)]">{copy.footnote}</p>
        </>
      ) : null}
    </div>
  );
}

function ImpactMonthRow({
  month,
  language,
  busy,
  pending,
  onSave,
  onClear,
  copy,
}: {
  month: AdoptionImpactMonth;
  language: "zh" | "en";
  busy: boolean;
  pending: boolean;
  onSave: (month: string, count: number, expectedVersion: number) => void;
  onClear: (month: string, expectedVersion: number) => Promise<void>;
  copy: Copy;
}) {
  const [value, setValue] = useState(month.manual ? String(month.manual.count) : "");
  const [clearOpen, setClearOpen] = useState(false);
  const label = formatAdminMonth(month.month, language);
  const saved = month.manual?.count ?? null;
  const parsed = value.trim() === "" ? null : Number(value);
  const invalid = parsed !== null && (!Number.isInteger(parsed) || parsed < 0 || parsed > 100000);
  const dirty = parsed !== saved;
  const saveDisabled = busy || invalid || !dirty || parsed === null;
  const save = () => {
    if (saveDisabled || parsed === null) return;
    onSave(month.month, parsed, month.manual?.version ?? 0);
  };

  return (
    <li className="grid gap-3 px-3 py-4 sm:grid-cols-[1fr_1.2fr_auto] sm:items-center">
      <div className="min-w-0">
        <p className="font-semibold text-[var(--color-panel)]">{label}</p>
        <p className="text-xs text-[var(--color-text-muted)]">
          {copy.systemCount(month.systemCount)}
        </p>
      </div>
      <div className="min-w-0">
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          max={100000}
          step={1}
          value={value}
          disabled={busy}
          placeholder={copy.manualPlaceholder}
          aria-label={copy.monthLabel(label)}
          onChange={(event) => setValue(event.target.value)}
          className="w-full max-w-56"
        />
        {invalid ? (
          <p role="alert" className="mt-1 text-xs text-[var(--color-error)]">
            {copy.invalid}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={saveDisabled} onClick={save}>
          {pending ? copy.saving : copy.save}
        </Button>
        {month.manual ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => setClearOpen(true)}
          >
            {copy.clear}
          </Button>
        ) : null}
      </div>
      <ConfirmActionDialog
        open={clearOpen}
        onOpenChange={(open) => {
          if (!open) setClearOpen(false);
        }}
        title={copy.clearTitle}
        consequence={copy.clearConsequence(label)}
        confirmLabel={copy.clearConfirm}
        destructive
        reason="none"
        onConfirm={async () => {
          if (month.manual) await onClear(month.month, month.manual.version);
        }}
      />
    </li>
  );
}
