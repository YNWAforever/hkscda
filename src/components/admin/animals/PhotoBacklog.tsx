import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchAdminJson } from "../../../lib/admin/http";
import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import {
  clearBacklogSkips,
  readBacklogSkipped,
  rememberBacklogProgress,
} from "../../../lib/operations/backlogProgress";
import { uploadAnimalPhoto } from "../animalPhotoUpload";
import { FocusShell, FocusStateMessage } from "../FocusShell";
import { useAdminCopy } from "../i18n/copy";
import { LoadFailure } from "../LoadFailure";
import { Button } from "../../ui/button";
import { backlogCopy } from "../content/backlogCopy";

type BacklogAnimal = {
  id: string;
  name: string;
  nameEn: string | null;
  type: "cat" | "dog";
  publicationState: "draft" | "published" | "unpublished";
};
type BacklogResponse = { remaining: number; animal: BacklogAnimal | null };

export function PhotoBacklog() {
  const copy = useAdminCopy(backlogCopy).photos;
  const queryClient = useQueryClient();
  const identity = useQuery(adminIdentityQueryOptions());
  const actorId = identity.data?.admin.authUserId ?? "";
  const [skipped, setSkipped] = useState<string[]>([]);
  useEffect(() => {
    if (!actorId) {
      setSkipped([]);
      setCompleted(false);
      return;
    }
    const stored = readBacklogSkipped("photo-missing", actorId);
    setSkipped(stored);
    setCompleted(false);
    rememberBacklogProgress("photo-missing", { actorId, skipped: stored });
  }, [actorId]);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [completed, setCompleted] = useState(false);
  const query = useQuery({
    queryKey: ["admin-photo-backlog", skipped],
    queryFn: ({ signal }) =>
      fetchAdminJson<BacklogResponse>("/api/admin/animals/photo-backlog", {
        method: "POST",
        body: JSON.stringify({ kind: "next", skip: skipped }),
        signal,
      }),
  });
  const animal = query.data?.animal ?? null;
  const restart = () => {
    setSkipped([]);
    setCompleted(false);
    clearBacklogSkips("photo-missing", { actorId });
  };

  async function command(body: unknown, success: string) {
    if (pending) return;
    setPending(true);
    setMessage("");
    try {
      await fetchAdminJson("/api/admin/animals/photo-backlog", {
        method: "POST",
        body: JSON.stringify(body),
      });
      setMessage(success);
      setCompleted(true);
      await queryClient.invalidateQueries({ queryKey: ["admin-photo-backlog"] });
      rememberBacklogProgress("photo-missing", { actorId, skipped });
    } catch {
      setMessage(copy.failed);
    } finally {
      setPending(false);
    }
  }

  const skippedState = skipped.length > 0 && !completed;

  return (
    <FocusShell
      backLabel={copy.dashboard}
      title={copy.title}
      intro={copy.intro}
      remainingLabel={animal ? copy.remaining(query.data?.remaining ?? 1) : undefined}
      skippedCount={skipped.length}
      restartLabel={copy.restart}
      onRestart={restart}
    >
      {query.isPending && <p role="status">{copy.loading}</p>}
      {query.error && <LoadFailure error={query.error} onRetry={() => void query.refetch()} />}
      {query.data && !animal && (
        <FocusStateMessage kind={skippedState ? "skipped" : "empty"}>
          {skippedState ? copy.pageSkipped : copy.empty}
        </FocusStateMessage>
      )}
      {message && <p role="status">{message}</p>}
      {animal && (
        <article className="space-y-4 rounded-lg border border-[var(--color-border)] p-4">
          <h2 className="text-xl font-semibold">
            {animal.name}
            {animal.nameEn ? ` / ${animal.nameEn}` : ""}
          </h2>
          <p>
            {copy.types[animal.type]} · {copy.states[animal.publicationState]}
          </p>
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex min-h-11 cursor-pointer items-center rounded border border-[var(--color-primary)] px-3 font-semibold">
              {copy.upload}
              <input
                className="sr-only"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={pending}
                onChange={async (event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (!file) return;
                  setPending(true);
                  const uploaded = await uploadAnimalPhoto({ animalId: animal.id, file });
                  setPending(false);
                  if (!uploaded.ok) {
                    setMessage(copy.failed);
                    return;
                  }
                  const read = await fetchAdminJson<{
                    draft: { revision: number } | null;
                  }>("/api/admin/animals/publication/", {
                    method: "POST",
                    body: JSON.stringify({ kind: "read", animal_id: animal.id }),
                  });
                  await command(
                    {
                      kind: "attach",
                      animalId: animal.id,
                      expectedRevision: read.draft?.revision ?? null,
                      path: uploaded.path,
                    },
                    copy.saved,
                  );
                }}
              />
            </label>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => command({ kind: "decline", animalId: animal.id }, copy.declined)}
            >
              {copy.decline}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => {
                const next = [...skipped, animal.id].slice(-100);
                setSkipped(next);
                setCompleted(false);
                rememberBacklogProgress("photo-missing", { actorId, skipped: next });
                setMessage("");
              }}
            >
              {copy.skip}
            </Button>
          </div>
        </article>
      )}
    </FocusShell>
  );
}
