import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { fetchAdminJson } from "../../../lib/admin/http";
import type { PartnerLogo } from "../../../lib/site/partnerLogos/types";
import { Button } from "../../ui/button";
import { LoadFailure } from "../LoadFailure";
import { useAdminCopy } from "../i18n/copy";
import { partnerLogosCopy } from "./partnerLogosCopy";
import { uploadPartnerLogo } from "./partnerLogoUpload";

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

  const logosQuery = useQuery({
    queryKey: ADMIN_PARTNER_LOGOS_QUERY_KEY,
    queryFn: () => fetchAdminJson<{ logos: PartnerLogo[] }>("/api/admin/site/partner-logos"),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ADMIN_PARTNER_LOGOS_QUERY_KEY });

  const command = useMutation({
    mutationFn: (body: unknown) =>
      fetchAdminJson<{ result: unknown }>("/api/admin/site/partner-logos", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      setError("");
      setDraft(null);
      return invalidate();
    },
    onError: () => setError(copy.errors.save),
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

  async function save() {
    if (!draft) return;
    setError("");
    if (!draft.name.trim()) {
      setError(copy.errors.name);
      return;
    }
    let imagePath = draft.imagePath;
    if (draft.file) {
      const uploaded = await uploadPartnerLogo(draft.file);
      if (!uploaded.ok) {
        setError(
          uploaded.reason === "type"
            ? copy.errors.imageType
            : uploaded.reason === "size"
              ? copy.errors.imageSize
              : copy.errors.upload,
        );
        return;
      }
      imagePath = uploaded.imagePath;
    } else if (!imagePath) {
      setError(copy.errors.missingImage);
      return;
    }
    command.mutate({
      action: "save",
      logo: {
        ...(draft.id ? { id: draft.id } : {}),
        name: draft.name.trim(),
        imagePath,
        width: draft.width,
        height: draft.height,
        sortOrder: draft.sortOrder,
        isActive: draft.isActive,
      },
    });
  }

  const logos = logosQuery.data?.logos ?? [];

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
          onClick={() => {
            setError("");
            setDraft(draftFor(null, logos.length));
          }}
        >
          {copy.add}
        </Button>
      </header>

      {error ? (
        <p role="alert" className="text-sm text-[var(--color-accent)]">
          {error}
        </p>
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
                        onClick={() => {
                          setError("");
                          setDraft(draftFor(logo, logo.sortOrder));
                        }}
                      >
                        {copy.actions.edit}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={toggle.isPending}
                        onClick={() => toggle.mutate({ id: logo.id, active: !logo.isActive })}
                      >
                        {logo.isActive ? copy.actions.deactivate : copy.actions.activate}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={index === 0 || reorder.isPending}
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
                        disabled={index === logos.length - 1 || reorder.isPending}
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

      {draft ? (
        <form
          className="space-y-4 border border-[var(--color-border)] p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <h2 className="text-lg font-bold">
            {draft.id ? copy.form.editTitle : copy.form.newTitle}
          </h2>
          <label className="block text-sm">
            {copy.form.name}
            <input
              className="mt-1 w-full border border-[var(--color-border)] p-2"
              value={draft.name}
              maxLength={120}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </label>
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
          <div className="flex flex-wrap gap-4">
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
                onChange={(event) => setDraft({ ...draft, sortOrder: Number(event.target.value) })}
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.isActive}
                onChange={(event) => setDraft({ ...draft, isActive: event.target.checked })}
              />
              {copy.form.active}
            </label>
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={command.isPending}>
              {command.isPending ? copy.form.saving : copy.form.save}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setDraft(null)}>
              {copy.form.cancel}
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
