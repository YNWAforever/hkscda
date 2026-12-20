import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchAdminJson } from "../../../lib/admin/http";
import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import {
  clearBacklogSkips,
  readBacklogSkipped,
  rememberBacklogProgress,
} from "../../../lib/operations/backlogProgress";
import { uploadAnimalPhoto } from "../animalPhotoUpload";
import { currentFocusQueueLinks, hrefWithQuery } from "../../../lib/operations/focusQueue";
import { FOCUS_CURRENT_ITEM_ID, FocusCompletion } from "../FocusCompletion";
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
  const [completion, setCompletion] = useState<{
    message: string;
    completedId: string;
    viewHref?: string;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const [completed, setCompleted] = useState(false);
  const inFlight = useRef(false);
  const queueLinks = currentFocusQueueLinks({
    pathname: "/admin",
    search: "?section=cat&missingPhoto=true&combined=true&backlog=photo",
  });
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
    setCompletion(null);
    setMessage("");
    setSkipped([]);
    setCompleted(false);
    clearBacklogSkips("photo-missing", { actorId });
  };

  async function command(body: unknown, success: string, animalForRecord: BacklogAnimal) {
    if (pending || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setMessage("");
    try {
      await fetchAdminJson("/api/admin/animals/photo-backlog", {
        method: "POST",
        body: JSON.stringify(body),
      });
      setCompletion({
        message: success,
        completedId: animalForRecord.id,
        viewHref: hrefWithQuery(
          `/admin/animals/${encodeURIComponent(animalForRecord.id)}/edit`,
          "",
          {
            section: animalForRecord.type,
            missingPhoto: true,
            ...(animalForRecord.type === "cat" ? { combined: true } : {}),
          },
        ),
      });
      setCompleted(true);
      await queryClient.invalidateQueries({ queryKey: ["admin-photo-backlog"] });
      rememberBacklogProgress("photo-missing", { actorId, skipped });
    } catch {
      setMessage(copy.failed);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  const skippedState = skipped.length > 0 && !completed;
  const hasNextItem = Boolean(completion && animal && animal.id !== completion.completedId);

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
      {message && (
        <p role="alert" className="text-sm text-[var(--color-error)]">
          {message}
        </p>
      )}
      {completion && (
        <FocusCompletion
          message={completion.message}
          focusKey={completion.completedId}
          nextTargetId={FOCUS_CURRENT_ITEM_ID}
          onNext={hasNextItem ? () => undefined : undefined}
          backHref={queueLinks.filteredHref}
          viewHref={completion.viewHref}
        />
      )}
      {animal && (
        <article
          id={hasNextItem ? FOCUS_CURRENT_ITEM_ID : undefined}
          tabIndex={hasNextItem ? -1 : undefined}
          className="space-y-4 rounded-lg border border-[var(--color-border)] p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
        >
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
                    animal,
                  );
                }}
              />
            </label>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() =>
                command({ kind: "decline", animalId: animal.id }, copy.declined, animal)
              }
            >
              {copy.decline}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => {
                setCompletion(null);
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
