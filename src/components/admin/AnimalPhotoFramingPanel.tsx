import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchAdminJson } from "../../lib/admin/http";
import {
  photoFramingStyle,
  photoProposalFileSchema,
  type PhotoFraming,
  type PhotoFramingBatch,
  type PhotoFramingCommand,
  type PhotoFramingPreview,
} from "../../lib/animals/photoFraming";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ConfirmActionDialog } from "./ConfirmActionDialog";
import { LoadFailure } from "./LoadFailure";
import { animalPhotoFramingCopy } from "./animalPhotoFramingCopy";
import { useAdminCopy } from "./i18n/copy";
import { formatAdminDateTime } from "./i18n/format";
import { useAdminLanguage } from "./adminI18n";

type Selection = "crop" | "fit" | "keep";
const endpoint = "/api/admin/animals/photo-framing";

function request<T>(command: PhotoFramingCommand) {
  return fetchAdminJson<T>(endpoint, { method: "POST", body: JSON.stringify(command) });
}

function hasManualFraming(row: PhotoFramingPreview) {
  return row.animal && (row.animal.focalX !== 50 || row.animal.focalY !== 50);
}

export function AnimalPhotoFramingPanel({
  target,
  initiallyOpen = false,
}: {
  target?: { id: string; source: string };
  initiallyOpen?: boolean;
}) {
  const copy = useAdminCopy(animalPhotoFramingCopy);
  const { language } = useAdminLanguage();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(initiallyOpen);
  const [rows, setRows] = useState<PhotoFramingPreview[]>([]);
  const [choices, setChoices] = useState<Record<string, Selection>>({});
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState<Exclude<
    PhotoFramingCommand,
    { action: "preview" }
  > | null>(null);
  const history = useQuery({
    queryKey: ["admin-animal-photo-framing-batches"],
    queryFn: () => fetchAdminJson<PhotoFramingBatch[]>(endpoint),
    enabled: open,
  });

  async function upload(file: File) {
    setRows([]);
    setChoices({});
    setError("");
    setMessage("");
    setLoading(true);
    try {
      if (file.size > 160 * 1024) throw new Error(copy.invalid);
      const { proposals } = photoProposalFileSchema.parse(JSON.parse(await file.text()));
      const selected = target
        ? proposals.filter((proposal) => proposal.source === target.source)
        : proposals;
      if (!selected.length) {
        setError(copy.noProposal);
        return;
      }
      await loadProposals(selected);
    } catch {
      setError(copy.invalid);
    } finally {
      setLoading(false);
    }
  }

  async function loadProposals(
    proposals: Pick<PhotoFramingPreview, "source" | "framing" | "review">[],
  ) {
    const result = await request<PhotoFramingPreview[]>({ action: "preview", proposals });
    setRows(target ? result.filter((row) => row.animal?.id === target.id) : result);
    if (target && !result.some((row) => row.animal?.id === target.id)) setError(copy.missing);
  }

  async function previewFit() {
    if (!target) return;
    setRows([]);
    setChoices({});
    setError("");
    setMessage("");
    setLoading(true);
    try {
      await loadProposals([{ source: target.source, framing: { mode: "fit" }, review: true }]);
    } catch {
      setError(copy.failed);
    } finally {
      setLoading(false);
    }
  }

  const eligible = rows.filter(
    (row) => row.animal && !row.review && !hasManualFraming(row) && !row.animal.framing,
  );
  const items = rows.flatMap((row) => {
    const choice = choices[row.source];
    if (!row.animal || hasManualFraming(row) || !choice || choice === "keep") return [];
    return [
      {
        animalId: row.animal.id,
        source: row.source,
        framing: choice === "fit" ? { mode: "fit" as const } : row.framing,
        expectedBatchId: row.animal.batchId,
      },
    ];
  });
  async function submitFramingBatch() {
    if (!pending) return;
    try {
      const result = await request<{ count: number }>(pending);
      setError("");
      setRows([]);
      setChoices({});
      setMessage(
        pending.action === "undo" ? copy.reverted(result.count) : copy.approved(result.count),
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-animals"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-animal-photo-framing-batches"] }),
      ]);
    } catch (failure) {
      if (failure && typeof failure === "object" && "status" in failure && failure.status === 409) {
        setRows([]);
        setChoices({});
        setPending(null);
        setError(copy.stale);
      } else {
        throw new Error(copy.failed);
      }
    }
  }

  return (
    <details
      open={open}
      className="rounded-lg border border-[var(--color-border)] p-3"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="min-h-11 cursor-pointer content-center font-medium">
        {target ? copy.individualTitle : copy.title}
      </summary>
      {open ? (
        <div className="space-y-3">
          <label className="block max-w-md">
            {copy.file}
            <Input
              type="file"
              accept=".json,application/json"
              disabled={loading}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void upload(file);
              }}
            />
          </label>
          {target && (
            <Button
              type="button"
              variant="outline"
              disabled={loading || pending !== null}
              onClick={() => void previewFit()}
            >
              {copy.previewFit}
            </Button>
          )}
          {loading ? <p role="status">{copy.loading}</p> : null}
          {message ? <p role="status">{message}</p> : null}
          {error ? <p role="alert">{error}</p> : null}
          {rows.length ? (
            <>
              <div className="flex flex-wrap gap-2">
                {!target && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!eligible.some((row) => !choices[row.source])}
                    onClick={() =>
                      setChoices((previous) => ({
                        ...Object.fromEntries(eligible.map((row) => [row.source, "crop" as const])),
                        ...previous,
                      }))
                    }
                  >
                    {copy.bulk}
                  </Button>
                )}
                <Button
                  type="button"
                  disabled={!items.length}
                  onClick={() =>
                    setPending({ action: "approve", batchId: crypto.randomUUID(), items })
                  }
                >
                  {copy.approve(items.length)}
                </Button>
              </div>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {rows.map((row) => {
                  const animal = row.animal;
                  if (!animal) return <p key={row.source}>{copy.missing}</p>;
                  const manual = hasManualFraming(row);
                  const selection = choices[row.source];
                  const current = animal.framing;
                  const suggested =
                    selection === "fit"
                      ? { mode: "fit" as const }
                      : selection === "keep"
                        ? current
                        : row.framing;
                  const focal = { objectPosition: `${animal.focalX}% ${animal.focalY}%` };
                  const image = (framing: PhotoFraming | null, caption: string) => (
                    <figure className="min-w-0">
                      <figcaption className="text-sm">{caption}</figcaption>
                      <div className="relative aspect-square overflow-hidden bg-[var(--color-surface-2)]">
                        <img
                          className="block h-full w-full object-cover"
                          src={row.source}
                          alt={animal.name}
                          style={framing ? photoFramingStyle(framing) : focal}
                          loading="lazy"
                        />
                      </div>
                    </figure>
                  );
                  return (
                    <article
                      key={row.source}
                      className="space-y-2 rounded border border-[var(--color-border)] p-3"
                    >
                      <h3 className="font-medium">{animal.name}</h3>
                      {manual ? (
                        <p>{copy.manual}</p>
                      ) : row.review || animal.framing ? (
                        <p>{copy.review}</p>
                      ) : null}
                      <div className="grid grid-cols-2 gap-2">
                        {image(current, copy.current)}
                        {image(suggested, copy.suggested)}
                      </div>
                      <details>
                        <summary className="cursor-pointer">{copy.full}</summary>
                        <img
                          src={row.source}
                          className="mx-auto w-full max-w-sm"
                          loading="lazy"
                          alt={animal.name}
                        />
                      </details>
                      {!manual ? (
                        <div className="flex flex-wrap gap-2">
                          {(["crop", "fit", "keep"] as const)
                            .filter((option) => option !== "crop" || row.framing.mode === "crop")
                            .map((option) => (
                              <Button
                                key={option}
                                type="button"
                                size="sm"
                                variant="outline"
                                aria-pressed={selection === option}
                                onClick={() =>
                                  setChoices((previous) => ({ ...previous, [row.source]: option }))
                                }
                              >
                                {copy[option]}
                              </Button>
                            ))}
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            </>
          ) : null}
          <h3 className="font-medium">{copy.history}</h3>
          {history.isLoading ? <p role="status">{copy.loading}</p> : null}
          {history.error ? (
            <LoadFailure error={history.error} onRetry={() => void history.refetch()} />
          ) : null}
          {!history.isLoading && history.data?.length === 0 ? <p>{copy.noHistory}</p> : null}
          <ul className="space-y-2">
            {history.data?.map((batch) => (
              <li key={batch.id} className="flex flex-wrap items-center gap-2">
                <time dateTime={batch.createdAt}>
                  {formatAdminDateTime(batch.createdAt, language)}
                </time>
                <span>{copy.approved(batch.count)}</span>
                {batch.undoneAt ? (
                  <span>{copy.undone}</span>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setPending({
                        action: "undo",
                        batchId: batch.id,
                      })
                    }
                  >
                    {copy.undo}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <ConfirmActionDialog
        open={pending !== null}
        onOpenChange={(next) => {
          if (!next) setPending(null);
        }}
        title={pending?.action === "approve" ? copy.approve(pending.items.length) : copy.undo}
        consequence={pending?.action === "approve" ? copy.applyNote : copy.undoNote}
        confirmLabel={
          pending?.action === "approve" ? copy.approve(pending.items.length) : copy.undo
        }
        reason="none"
        onConfirm={submitFramingBatch}
      />
    </details>
  );
}
