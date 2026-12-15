import { useId, useState, type ReactNode } from "react";
import { fetchAdminJson } from "../../../lib/admin/http";
import type { ContentSummary } from "../../../lib/content/types";
import { Button } from "../../ui/button";
import { DataTable, type DataTableColumn } from "../DataTable";
import { useAdminCopy } from "../i18n/copy";
import { managementCopy } from "./managementCopy";

type Field = "contentOwner" | "sourceReference";

function editable(row: ContentSummary) {
  return (
    Number.isInteger(row.version) &&
    row.contentClass !== undefined &&
    row.contentOwner !== undefined &&
    row.sourceReference !== undefined &&
    row.effectiveFrom !== undefined &&
    row.effectiveUntil !== undefined
  );
}

export function ContentBulkTable({
  rows,
  columns,
  empty,
  renderMobileContent,
  loading,
  fetching,
  error,
  onRefresh,
  onSaved,
  busy,
  setBusy,
}: {
  rows: ContentSummary[];
  columns: DataTableColumn<ContentSummary>[];
  empty: string;
  renderMobileContent: (row: ContentSummary) => ReactNode;
  loading: boolean;
  fetching?: boolean;
  error?: string | null;
  onRefresh: () => void;
  onSaved?: () => void;
  busy: boolean;
  setBusy: (value: boolean) => void;
}) {
  const copy = useAdminCopy(managementCopy);
  const bulk = copy.bulk;
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<ContentSummary[]>([]);
  const [field, setField] = useState<Field>("contentOwner");
  const [value, setValue] = useState("");
  const [result, setResult] = useState<{ saved: number; failed: string[] } | null>(null);
  const locked = busy || loading || fetching || Boolean(error);
  const eligible = rows.filter(editable);
  const lockedRows = rows.length - eligible.length;
  // Once the list has loaded, say why the action is off instead of leaving a dead button.
  const nothingToEdit = !editing && !locked && eligible.length === 0;
  const hintId = useId();
  const maxLength = field === "contentOwner" ? 120 : 500;
  const text = value.trim();
  const stale = selected.some(
    (item) => !rows.some((row) => row.id === item.id && row.version === item.version),
  );
  const canSave =
    !locked && !stale && selected.length > 0 && text.length > 0 && text.length <= maxLength;

  async function save() {
    if (!canSave) return;
    setBusy(true);
    setResult(null);
    const failed: string[] = [];
    let saved = 0;
    try {
      for (const item of selected) {
        try {
          await fetchAdminJson(`/api/admin/content/${item.id}/publication-metadata`, {
            method: "PUT",
            body: JSON.stringify({
              expectedVersion: item.version,
              contentClass: item.contentClass,
              contentOwner: item.contentOwner,
              sourceReference: item.sourceReference,
              effectiveFrom: item.effectiveFrom,
              effectiveUntil: item.effectiveUntil,
              [field]: text,
            }),
          });
          saved++;
        } catch {
          failed.push(item.title);
        }
      }
      setSelected([]);
      setResult({ saved, failed });
      onSaved?.();
    } finally {
      setBusy(false);
    }
  }

  const selection: DataTableColumn<ContentSummary> = {
    id: "select",
    header: bulk.select,
    nowrap: true,
    className: "w-16",
    cell: (item) => (
      <label className="inline-flex min-h-11 min-w-11 items-center justify-center">
        <input
          type="checkbox"
          className="h-5 w-5 accent-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
          aria-label={bulk.selectTitle(item.title)}
          aria-describedby={!editable(item) ? `${hintId}-locked` : undefined}
          checked={selected.some((row) => row.id === item.id)}
          disabled={locked || !editable(item)}
          onChange={(event) => {
            setResult(null);
            setSelected(
              event.target.checked
                ? [...selected, item]
                : selected.filter((row) => row.id !== item.id),
            );
          }}
        />
      </label>
    ),
  };
  return (
    <>
      {onSaved && (
        <div className="space-y-3">
          {/* A neutral action: bulk edit changes metadata, it does not delete anything. */}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              aria-expanded={editing}
              aria-describedby={nothingToEdit ? hintId : undefined}
              disabled={busy || (!editing && (locked || !eligible.length))}
              onClick={() => {
                setEditing(!editing);
                setSelected([]);
                setValue("");
                setResult(null);
              }}
            >
              {editing ? bulk.close : bulk.edit}
            </Button>
            {nothingToEdit && (
              <p id={hintId} className="text-sm text-[var(--color-text-muted)]">
                {bulk.nothingToEdit}
              </p>
            )}
          </div>
          {editing && (
            <fieldset
              disabled={locked}
              className="space-y-3 rounded-lg border border-[var(--color-border)] p-4"
            >
              <p className="text-sm text-[var(--color-text-muted)]">{bulk.selectionHint}</p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className="btn-secondary min-h-11"
                  onClick={() => {
                    setSelected(eligible);
                    setResult(null);
                  }}
                >
                  {bulk.selectPage}
                </button>
                <button
                  type="button"
                  disabled={!selected.length}
                  className="btn-secondary min-h-11"
                  onClick={() => setSelected([])}
                >
                  {bulk.clear}
                </button>
                <span
                  role="status"
                  className="rounded-full bg-[var(--color-surface-2)] px-2.5 py-1 text-xs font-semibold tabular-nums"
                >
                  {bulk.selected(selected.length)}
                </span>
              </div>
              {lockedRows > 0 && (
                <p id={`${hintId}-locked`} className="text-xs text-[var(--color-text-muted)]">
                  {bulk.lockedCount(lockedRows)}
                </p>
              )}
              <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void save();
                }}
              >
                <label className="grid gap-1">
                  {bulk.field}
                  <select
                    className="min-h-11 rounded border px-2"
                    value={field}
                    onChange={(event) => {
                      setField(event.target.value as Field);
                      setValue("");
                      setResult(null);
                    }}
                  >
                    <option value="contentOwner">{bulk.owner}</option>
                    <option value="sourceReference">{bulk.source}</option>
                  </select>
                </label>
                <label className="grid min-w-0 flex-1 gap-1">
                  {bulk.newValue}
                  <input
                    className="min-h-11 w-full rounded border px-2"
                    maxLength={maxLength}
                    required
                    value={value}
                    onChange={(event) => setValue(event.target.value)}
                  />
                </label>
                <button className="btn-primary min-h-11" disabled={!canSave}>
                  {busy ? bulk.saving : bulk.save(selected.length)}
                </button>
              </form>
              {stale && <p role="alert">{bulk.stale}</p>}
            </fieldset>
          )}
          {result && (
            <div role={result.failed.length ? "alert" : "status"}>
              <p>{bulk.saved(result.saved)}</p>
              {result.failed.length > 0 && (
                <>
                  <p>{bulk.failed}</p>
                  <ul className="list-inside list-disc">
                    {result.failed.map((title, index) => (
                      <li key={index}>{title}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </div>
      )}
      <DataTable
        columns={editing ? [selection, ...columns] : columns}
        rows={rows}
        getRowKey={(item) => item.id}
        loading={loading}
        empty={empty}
        renderMobileCard={(row) => (
          <div className="flex items-start gap-3">
            {editing && selection.cell(row)}
            {renderMobileContent(row)}
          </div>
        )}
        error={error}
        onRetry={onRefresh}
        accessibleLabel={copy.title}
      />
    </>
  );
}
