import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { fetchAdminJson } from "../../../lib/admin/http";
import {
  ADOPTION_IMPORT_MAX_CHARS,
  type AdoptionImportHistoryRow,
  type AdoptionImportPreview,
} from "../../../lib/adoptionImpact/import";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { LoadFailure } from "../LoadFailure";
import { useAdminCopy } from "../i18n/copy";
import { adoptionImpactCopy } from "./adoptionImpactCopy";

const endpoint = "/api/admin/adoption-impact";
const historyKey = ["admin-adoption-impact-history"];

export function AdoptionImpactImport({ onImported }: { onImported: () => Promise<unknown> }) {
  const copy = useAdminCopy(adoptionImpactCopy).csv;
  const queryClient = useQueryClient();
  const [preview, setPreview] = useState<AdoptionImportPreview[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [reading, setReading] = useState(false);
  const history = useQuery({
    queryKey: historyKey,
    queryFn: () => fetchAdminJson<AdoptionImportHistoryRow[]>(`${endpoint}?history=1`),
    enabled: showHistory,
  });
  const commit = useMutation({
    mutationFn: () =>
      fetchAdminJson<{ changed: number; unchanged: number }>(endpoint, {
        method: "PUT",
        body: JSON.stringify({
          rows: preview.map(({ month, catCount, dogCount, expectedVersion }) => ({
            month,
            catCount,
            dogCount,
            expectedVersion,
          })),
        }),
      }),
    onSuccess: async (result) => {
      setPreview([]);
      setError("");
      setNotice(copy.saved(result.changed, result.unchanged));
      await Promise.all([onImported(), queryClient.invalidateQueries({ queryKey: historyKey })]);
    },
    onError: (failure) => {
      if (failure && typeof failure === "object" && "status" in failure && failure.status === 409) {
        setPreview([]);
        setError(copy.conflict);
      } else {
        setError(copy.failed);
      }
    },
  });

  async function read(file: File) {
    setReading(true);
    setPreview([]);
    setNotice("");
    setError("");
    try {
      if (file.size > ADOPTION_IMPORT_MAX_CHARS) throw new Error(copy.invalid);
      setPreview(
        await fetchAdminJson<AdoptionImportPreview[]>(endpoint, {
          method: "PATCH",
          body: JSON.stringify({ csv: await file.text() }),
        }),
      );
    } catch {
      setError(copy.invalid);
    } finally {
      setReading(false);
    }
  }

  const changes = preview.filter((row) => row.change !== "unchanged").length;
  return (
    <section className="space-y-3 rounded-md border border-[var(--color-border)] p-4">
      <h2 className="font-semibold">{copy.title}</h2>
      <p className="text-sm text-[var(--color-text-muted)]">{copy.instructions}</p>
      <label className="block max-w-md space-y-2">
        <span className="text-sm font-medium">{copy.file}</span>
        <Input
          type="file"
          accept=".csv,text/csv"
          disabled={reading || commit.isPending}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void read(file);
          }}
        />
      </label>
      {reading ? <p role="status">{copy.reading}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      {preview.length > 0 ? (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">{copy.preview}</caption>
              <thead>
                <tr>
                  <th scope="col">{copy.month}</th>
                  <th scope="col">{copy.cats}</th>
                  <th scope="col">{copy.dogs}</th>
                  <th scope="col">{copy.total}</th>
                  <th scope="col">{copy.current}</th>
                  <th scope="col">{copy.change}</th>
                </tr>
              </thead>
              <tbody>
                {preview.map((row) => (
                  <tr key={row.month} className="border-t border-[var(--color-border)]">
                    <th scope="row" className="py-1">
                      {row.month}
                    </th>
                    <td>{row.catCount}</td>
                    <td>{row.dogCount}</td>
                    <td>{row.catCount + row.dogCount}</td>
                    <td>
                      {row.current?.count ?? "—"}
                      {row.current?.catCount != null
                        ? ` (${row.current.catCount} / ${row.current.dogCount})`
                        : ""}
                    </td>
                    <td>{copy.status[row.change]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button
            type="button"
            disabled={changes === 0 || commit.isPending}
            onClick={() => commit.mutate()}
          >
            {copy.confirm(changes)}
          </Button>
        </>
      ) : null}
      <details onToggle={(event) => setShowHistory(event.currentTarget.open)}>
        <summary className="cursor-pointer">{copy.history}</summary>
        {history.isFetching ? <p role="status">{copy.reading}</p> : null}
        {history.error ? (
          <LoadFailure error={history.error} onRetry={() => void history.refetch()} />
        ) : null}
        {history.data?.length === 0 ? <p>{copy.empty}</p> : null}
        {history.data?.length ? (
          <table className="mt-2 w-full text-left text-sm">
            <thead>
              <tr>
                <th scope="col">{copy.month}</th>
                <th scope="col">{copy.cats}</th>
                <th scope="col">{copy.dogs}</th>
                <th scope="col">{copy.total}</th>
              </tr>
            </thead>
            <tbody>
              {history.data.map((row) => (
                <tr key={row.month} className="border-t border-[var(--color-border)]">
                  <th scope="row" className="py-1">
                    {row.month}
                  </th>
                  <td>{row.catCount ?? "—"}</td>
                  <td>{row.dogCount ?? "—"}</td>
                  <td>{row.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </details>
    </section>
  );
}
