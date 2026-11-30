import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { fetchAdminJson } from "../../../lib/admin/http";
import type { PartnerLogo } from "../../../lib/site/partnerLogos/types";
import { Button } from "../../ui/button";
import { LoadFailure } from "../LoadFailure";
import { useAdminCopy } from "../i18n/copy";
import { partnerLogosCopy } from "./partnerLogosCopy";
import {
  PARTNER_LOGO_MAX_BYTES,
  PARTNER_LOGO_MIME_TYPES,
  uploadPartnerLogo,
} from "./partnerLogoUpload";

export const ADMIN_PARTNER_LOGOS_QUERY_KEY = ["admin-partner-logos"] as const;

type Draft = {
  id?: string;
  name: string;
  imagePath: string;
  width: number;
  height: number;
  sortOrder: number;
  isActive: boolean;
  file: File | null;
};

function draftFor(logo: PartnerLogo | null, nextOrder: number): Draft {
  return logo
    ? {
        id: logo.id,
        name: logo.name,
        imagePath: logo.imagePath,
        width: logo.width,
        height: logo.height,
        sortOrder: logo.sortOrder,
        isActive: logo.isActive,
        file: null,
      }
    : {
        name: "",
        imagePath: "",
        width: 106,
        height: 106,
        sortOrder: nextOrder,
        isActive: true,
        file: null,
      };
}

function move(ids: string[], index: number, direction: -1 | 1): string[] {
  const target = index + direction;
  if (target < 0 || target >= ids.length) return ids;
  const next = [...ids];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item!);
  return next;
}

export function PartnerLogosManagement() {
  const copy = useAdminCopy(partnerLogosCopy);
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");

  const [notice, setNotice] = useState("");
  const [filePreview, setFilePreview] = useState("");
  const uploadedPaths = useRef(new WeakMap<File, string>());
  const file = draft?.file;
  const nameInput = useRef<HTMLInputElement>(null);
  const editing = draft?.id ?? (draft ? "new" : null);
  useEffect(() => {
    if (editing) nameInput.current?.focus();
  }, [editing]);
  useEffect(() => {
    setFilePreview("");
    if (
      !file ||
      file.size > PARTNER_LOGO_MAX_BYTES ||
      !PARTNER_LOGO_MIME_TYPES.some((type) => type === file.type)
    )
      return;
    const reader = new FileReader();
    reader.onload = () => setFilePreview(String(reader.result));
    reader.readAsDataURL(file);
    return () => reader.abort();
  }, [file]);

  const logosQuery = useQuery({
    queryKey: ADMIN_PARTNER_LOGOS_QUERY_KEY,
    queryFn: () => fetchAdminJson<{ logos: PartnerLogo[] }>("/api/admin/site/partner-logos"),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ADMIN_PARTNER_LOGOS_QUERY_KEY });

  const command = useMutation({
    mutationFn: async (draft: Draft) => {
      let imagePath = draft.file ? uploadedPaths.current.get(draft.file) : draft.imagePath;
      if (draft.file && !imagePath) {
        const uploaded = await uploadPartnerLogo(draft.file);
        if (!uploaded.ok) {
          throw new Error(
            uploaded.reason === "type"
              ? copy.errors.imageType
              : uploaded.reason === "size"
                ? copy.errors.imageSize
                : copy.errors.upload,
          );
        }
        imagePath = uploaded.imagePath;
        // Keep the uploaded path if saving the record fails, so retrying doesn't upload again.
        uploadedPaths.current.set(draft.file, imagePath);
      }
      const { file: _file, ...logo } = draft;
      try {
        await fetchAdminJson("/api/admin/site/partner-logos", {
          method: "POST",
          body: JSON.stringify({
            action: "save",
            logo: { ...logo, name: logo.name.trim(), imagePath },
          }),
        });
      } catch {
        throw new Error(copy.errors.save);
      }
    },
    onSuccess: () => {
      setError("");
      setDraft(null);
      setNotice(copy.form.saved);
      return invalidate();
    },
    onError: (failure) => setError(failure.message),
  });

  const toggle = useMutation({
    mutationFn: (input: { id: string; active: boolean }) =>
      fetchAdminJson<{ result: unknown }>("/api/admin/site/partner-logos", {
        method: "POST",
        body: JSON.stringify({ action: "toggle", ...input }),
      }),
    onSuccess: () => invalidate(),
    onError: () => setError(copy.errors.save),
  });

  const reorder = useMutation({
    mutationFn: (ids: string[]) =>
      fetchAdminJson<{ result: unknown }>("/api/admin/site/partner-logos", {
        method: "POST",
        body: JSON.stringify({ action: "reorder", ids }),
      }),
    onSuccess: () => invalidate(),
    onError: () => setError(copy.errors.reorder),
  });

  function save() {
    if (!draft || command.isPending) return;
    setError("");
    setNotice("");
    if (!draft.name.trim()) {
      setError(copy.errors.name);
      return;
    }
    if (!draft.file && !draft.imagePath) {
      setError(copy.errors.missingImage);
      return;
    }
    command.mutate(draft);
  }

  const logos = logosQuery.data?.logos ?? [];
  const currentLogo = draft?.id ? logos.find((logo) => logo.id === draft.id) : undefined;

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">{copy.title}</h1>
          <p className="mt-2 max-w-2xl text-sm text-[var(--color-text-muted)]">
            {copy.description}
          </p>
        </div>
        <Button
          type="button"
          disabled={logosQuery.isPending || logosQuery.isError || command.isPending}
          onClick={() => {
            setError("");
            setNotice("");
            setDraft(draftFor(null, Math.min(999, (logos.at(-1)?.sortOrder ?? -1) + 1)));
          }}
        >
          {copy.add}
        </Button>
      </header>

      {notice ? <p role="status">{notice}</p> : null}
      {error ? (
        <p role="alert" className="text-sm text-[var(--color-accent)]">
          {error}
        </p>
      ) : null}

      {draft ? (
        <form
          key={editing}
          className="space-y-4 border border-[var(--color-border)] p-4"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <fieldset disabled={command.isPending} className="space-y-4">
            <h2 className="text-lg font-bold">
              {draft.id ? copy.form.editTitle : copy.form.newTitle}
            </h2>
            <label className="block text-sm">
              {copy.form.name}
              <input
                className="mt-1 w-full border border-[var(--color-border)] p-2"
                ref={nameInput}
                value={draft.name}
                maxLength={120}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </label>
            {(filePreview || currentLogo?.imageUrl) && (
              <img
                src={filePreview || currentLogo?.imageUrl}
                alt={copy.form.preview}
                className="h-24 max-w-full rounded-md border border-[var(--color-border)] object-contain p-2"
              />
            )}
            <label className="block text-sm">
              {copy.form.image}
              <input
                className="mt-1 block w-full"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => setDraft({ ...draft, file: event.target.files?.[0] ?? null })}
              />
              <span className="mt-1 block text-xs text-[var(--color-text-muted)]">
                {draft.id ? copy.form.keepImage : copy.form.imageHint}
              </span>
            </label>
            <details>
              <summary className="cursor-pointer">{copy.form.layout}</summary>
              <div className="mt-3 flex flex-wrap gap-4">
                <label className="text-sm">
                  {copy.form.width}
                  <input
                    className="mt-1 w-28 border border-[var(--color-border)] p-2"
                    type="number"
                    min={16}
                    max={2000}
                    value={draft.width}
                    onChange={(event) => setDraft({ ...draft, width: Number(event.target.value) })}
                  />
                </label>
                <label className="text-sm">
                  {copy.form.height}
                  <input
                    className="mt-1 w-28 border border-[var(--color-border)] p-2"
                    type="number"
                    min={16}
                    max={2000}
                    value={draft.height}
                    onChange={(event) => setDraft({ ...draft, height: Number(event.target.value) })}
                  />
                </label>
                <label className="text-sm">
                  {copy.form.sortOrder}
                  <input
                    className="mt-1 w-28 border border-[var(--color-border)] p-2"
                    type="number"
                    min={0}
                    max={999}
                    value={draft.sortOrder}
                    onChange={(event) =>
                      setDraft({ ...draft, sortOrder: Number(event.target.value) })
                    }
                  />
                </label>
              </div>
            </details>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.isActive}
                onChange={(event) => setDraft({ ...draft, isActive: event.target.checked })}
              />
              {copy.form.active}
            </label>
            <div className="flex gap-2">
              <Button type="submit" disabled={command.isPending}>
                {command.isPending ? copy.form.saving : copy.form.save}
              </Button>
              <Button type="button" variant="secondary" onClick={() => setDraft(null)}>
                {copy.form.cancel}
              </Button>
            </div>
          </fieldset>
        </form>
      ) : null}

      {logosQuery.isError ? (
        <LoadFailure
          error={logosQuery.error}
          title={copy.loadFailed}
          onRetry={() => void logosQuery.refetch()}
          retryLabel={copy.retry}
        />
      ) : logosQuery.isPending ? (
        <p className="text-sm text-[var(--color-text-muted)]">{copy.loading}</p>
      ) : logos.length === 0 ? (
        <p className="text-sm text-[var(--color-text-muted)]">{copy.empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[var(--color-text-muted)]">
                <th className="py-2 pr-3">{copy.columns.logo}</th>
                <th className="py-2 pr-3">{copy.columns.name}</th>
                <th className="py-2 pr-3">{copy.columns.size}</th>
                <th className="py-2 pr-3">{copy.columns.order}</th>
                <th className="py-2 pr-3">{copy.columns.status}</th>
                <th className="py-2">{copy.columns.actions}</th>
              </tr>
            </thead>
            <tbody>
              {logos.map((logo, index) => (
                <tr key={logo.id} className="border-t border-[var(--color-border)]">
                  <td className="py-2 pr-3">
                    <img
                      src={logo.imageUrl}
                      alt=""
                      className="h-10 w-auto max-w-24 object-contain"
                    />
                  </td>
                  <td className="py-2 pr-3">{logo.name}</td>
                  <td className="py-2 pr-3">
                    {logo.width}×{logo.height}
                  </td>
                  <td className="py-2 pr-3">{logo.sortOrder}</td>
                  <td className="py-2 pr-3">
                    {logo.isActive ? copy.status.active : copy.status.inactive}
                  </td>
                  <td className="py-2">
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={command.isPending}
                        onClick={() => {
                          setError("");
                          setNotice("");
                          setDraft(draftFor(logo, logo.sortOrder));
                        }}
                      >
                        {copy.actions.edit}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={toggle.isPending || command.isPending}
                        onClick={() => toggle.mutate({ id: logo.id, active: !logo.isActive })}
                      >
                        {logo.isActive ? copy.actions.deactivate : copy.actions.activate}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={index === 0 || reorder.isPending || command.isPending}
                        onClick={() =>
                          reorder.mutate(
                            move(
                              logos.map((row) => row.id),
                              index,
                              -1,
                            ),
                          )
                        }
                      >
                        {copy.actions.moveUp}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={
                          index === logos.length - 1 || reorder.isPending || command.isPending
                        }
                        onClick={() =>
                          reorder.mutate(
                            move(
                              logos.map((row) => row.id),
                              index,
                              1,
                            ),
                          )
                        }
                      >
                        {copy.actions.moveDown}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
