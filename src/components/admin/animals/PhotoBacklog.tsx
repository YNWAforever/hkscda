import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchAdminJson } from "../../../lib/admin/http";
import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import {
  clearBacklogSkips,
  readBacklogSkipped,
  rememberBacklogProgress,
} from "../../../lib/operations/backlogProgress";
import { uploadAnimalPhoto } from "../animalPhotoUpload";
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
    setSkipped(actorId ? readBacklogSkipped("photo-missing", actorId) : []);
  }, [actorId]);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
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
      await queryClient.invalidateQueries({ queryKey: ["admin-photo-backlog"] });
      rememberBacklogProgress("photo-missing", { actorId, skipped });
    } catch {
      setMessage(copy.failed);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
      <Link to="/admin/tasks" className="inline-flex min-h-11 items-center underline">
        {copy.dashboard}
      </Link>
      <h1 tabIndex={-1} className="text-2xl font-bold">
        {copy.title}
      </h1>
      <p>{copy.intro}</p>
      {query.isPending && <p role="status">{copy.loading}</p>}
      {query.error && <LoadFailure error={query.error} onRetry={() => void query.refetch()} />}
      {query.data && !animal && <p role="status">{copy.empty}</p>}
      {message && <p role="status">{message}</p>}
      {animal && (
        <article className="space-y-4 rounded-lg border border-[var(--color-border)] p-4">
          <p>{copy.remaining(query.data?.remaining ?? 1)}</p>
          <h2 className="text-xl font-semibold">
            {animal.name}
            {animal.nameEn ? ` / ${animal.nameEn}` : ""}
          </h2>
          <p>
            {copy.types[animal.type]} \u00b7 {copy.states[animal.publicationState]}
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
                rememberBacklogProgress("photo-missing", { actorId, skipped: next });
                setMessage("");
              }}
            >
              {copy.skip}
            </Button>
            {skipped.length > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setSkipped([]);
                  clearBacklogSkips("photo-missing", { actorId });
                }}
              >
                {copy.restart}
              </Button>
            )}
          </div>
        </article>
      )}
    </section>
  );
}
