import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Pencil, Plus, Save, Trash2, X } from "lucide-react";
import { useId, useMemo, useState } from "react";
import type { FormEvent } from "react";

import { adminErrorMessage } from "../../../lib/admin/session";
import type { CoordinatorStatus, CoordinatorStatusCategory } from "../../../lib/adoptions/types";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { Switch } from "../../ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../../ui/table";
import { Tabs, TabsList, TabsTrigger } from "../../ui/tabs";
import { useAdminPageCopy } from "../adminPageCopy";
import { ConfirmActionDialog } from "../ConfirmActionDialog";
import { requiredReasonDialog } from "../confirmActionState";
import { LoadFailure } from "../LoadFailure";
import { coordinatorStatusesQuery } from "./coordinatorStatusesQuery";
import { coordinatorReferenceDataQuery } from "./coordinatorReferenceDataQuery";
import { fetchCoordinatorJson } from "./api";
import {
  buildStatusMutationPayload,
  createBlankStatusForm,
  getStatusFormErrors,
  statusToStatusForm,
} from "./statusAdminLogic";
import type { StatusFormState } from "./statusAdminLogic";
import { sendStatusDelete, statusDeleteRequest } from "./statusDelete";
import type { StatusDeleteRequest } from "./statusDelete";

type StatusResponse = {
  status: CoordinatorStatus;
};

const CATEGORY_OPTIONS: CoordinatorStatusCategory[] = [
  "adoption_case",
  "animal_lifecycle",
  "match",
  "followup",
  "final_outcome",
];

const COLOR_OPTIONS = [
  { value: "blue", swatchClassName: "bg-[var(--color-panel)]" },
  { value: "amber", swatchClassName: "bg-[var(--color-warning)]" },
  { value: "cyan", swatchClassName: "bg-[var(--color-lavender-deep)]" },
  { value: "purple", swatchClassName: "bg-[var(--color-secondary)]" },
  { value: "indigo", swatchClassName: "bg-[var(--color-panel-2)]" },
  { value: "green", swatchClassName: "bg-[var(--color-success)]" },
  { value: "red", swatchClassName: "bg-[var(--color-error)]" },
  { value: "slate", swatchClassName: "bg-[var(--color-text-muted)]" },
  { value: "coral", swatchClassName: "bg-[var(--color-primary)]" },
] as const;

function getCategoryLabel(
  category: CoordinatorStatusCategory,
  copy: ReturnType<typeof useAdminPageCopy>["pageCopy"],
) {
  return copy.statuses.categories[category]?.label ?? category;
}

function getColorOption(color: string) {
  return COLOR_OPTIONS.find((option) => option.value === color);
}

function getColorOptionsForValue(color: string) {
  if (!color || getColorOption(color)) return COLOR_OPTIONS;
  return [...COLOR_OPTIONS, { value: color, swatchClassName: "bg-[var(--color-border)]" }];
}

function FlagBadge({ children }: { children: React.ReactNode }) {
  return (
    <Badge
      variant="outline"
      className="border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-panel)]"
    >
      {children}
    </Badge>
  );
}

export function StatusLoadErrorRow({
  message,
  error,
  onRetry,
}: {
  message: string;
  error: unknown;
  onRetry: () => void;
}) {
  return (
    <TableRow>
      <TableCell colSpan={5} className="px-4 py-4">
        <LoadFailure error={error} onRetry={onRetry} title={message} className="border-0" />
      </TableCell>
    </TableRow>
  );
}

// admin-status-ok: a form field error message for the status editor, not a status colour
export function StatusFieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;

  return (
    <p id={id} role="alert" className="text-xs text-[var(--color-error)]">
      {message}
    </p>
  );
}

export function StatusAdmin() {
  const categoryPanelId = useId();
  const { language, pageCopy } = useAdminPageCopy();
  const copy = pageCopy.statuses;
  const queryClient = useQueryClient();
  const [selectedCategory, setSelectedCategory] =
    useState<CoordinatorStatusCategory>("adoption_case");
  const [form, setForm] = useState<StatusFormState>(() => createBlankStatusForm("adoption_case"));
  const [originalForm, setOriginalForm] = useState<StatusFormState | null>(null);

  const { data, error, isLoading, refetch } = useQuery(coordinatorStatusesQuery);

  const statuses = useMemo(() => data?.statuses ?? [], [data?.statuses]);
  const visibleStatuses = useMemo(
    () =>
      statuses
        .filter((status) => status.category === selectedCategory)
        .sort(
          (left, right) =>
            left.sortOrder - right.sortOrder || left.labelZh.localeCompare(right.labelZh),
        ),
    [selectedCategory, statuses],
  );

  const saveMutation = useMutation<StatusResponse, Error, void>({
    mutationFn: () => {
      const payload = buildStatusMutationPayload(form, originalForm);
      if (!payload) {
        throw new Error(copy.noChanges);
      }

      if (form.id) {
        return fetchCoordinatorJson<StatusResponse>(
          `/api/admin/adoptions/statuses/${encodeURIComponent(form.id)}`,
          {
            method: "PATCH",
            body: JSON.stringify(payload),
          },
        );
      }

      return fetchCoordinatorJson<StatusResponse>("/api/admin/adoptions/statuses", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: async ({ status }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: coordinatorStatusesQuery.queryKey }),
        queryClient.invalidateQueries({ queryKey: coordinatorReferenceDataQuery.queryKey }),
      ]);
      setSelectedCategory(status.category);
      setForm(createBlankStatusForm(status.category));
      setOriginalForm(null);
    },
  });

  const [deleteTarget, setDeleteTarget] = useState<CoordinatorStatus | null>(null);
  const deleteMutation = useMutation<
    unknown,
    Error,
    StatusDeleteRequest & { category: CoordinatorStatusCategory }
  >({
    mutationFn: (variables) => sendStatusDelete(variables, language),
    onSuccess: async (_response, status) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: coordinatorStatusesQuery.queryKey }),
        queryClient.invalidateQueries({ queryKey: coordinatorReferenceDataQuery.queryKey }),
      ]);
      setForm(createBlankStatusForm(status.category));
      setOriginalForm(null);
    },
  });

  const isEditing = form.id !== null;
  const formErrors = getStatusFormErrors(form);
  const hasFormErrors = Object.keys(formErrors).length > 0;
  const mutationPayload = hasFormErrors ? null : buildStatusMutationPayload(form, originalForm);
  const canSave = mutationPayload !== null && !saveMutation.isPending;
  const selectedCategoryLabel = getCategoryLabel(selectedCategory, pageCopy);
  const colorOptions = getColorOptionsForValue(form.color);
  const visibleKeyError = formErrors.key;
  const visibleLabelZhError = formErrors.labelZh;
  const visibleLabelEnError = formErrors.labelEn;
  const visibleSortOrderError = formErrors.sortOrder;

  function resetForm(category = selectedCategory) {
    saveMutation.reset();
    setForm(createBlankStatusForm(category));
    setOriginalForm(null);
  }

  function handleCategoryChange(value: string) {
    const category = value as CoordinatorStatusCategory;
    setSelectedCategory(category);
    resetForm(category);
  }

  function handleEdit(status: CoordinatorStatus) {
    saveMutation.reset();
    const nextForm = statusToStatusForm(status);
    setSelectedCategory(status.category);
    setForm(nextForm);
    setOriginalForm(nextForm);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    saveMutation.mutate();
  }

  function handleDelete(status: CoordinatorStatus) {
    if (status.isSystem || deleteMutation.isPending) return;
    setDeleteTarget(status);
  }

  return (
    <div className="space-y-5 p-6">
      {/* required-reason: coordinator_status.delete */}
      <ConfirmActionDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={pageCopy.common.delete}
        consequence={
          deleteTarget ? copy.deleteConfirm(deleteTarget.labelZh, deleteTarget.labelEn) : ""
        }
        confirmLabel={pageCopy.common.delete}
        destructive
        reason={requiredReasonDialog}
        onConfirm={async (reason) => {
          const request = statusDeleteRequest(deleteTarget?.id ?? null, reason);
          if (deleteTarget && request) {
            await deleteMutation.mutateAsync({ ...request, category: deleteTarget.category });
          }
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-panel)]">{copy.title}</h1>
          <p className="text-sm text-[var(--color-text-muted)]">
            {copy.subtitle(statuses.length, CATEGORY_OPTIONS.length)}
          </p>
        </div>
        <Button type="button" variant="outline" onClick={() => resetForm()}>
          <Plus className="h-4 w-4" />
          {copy.newStatus}
        </Button>
      </div>

      <Tabs value={selectedCategory} onValueChange={handleCategoryChange}>
        <TabsList
          aria-label={copy.fields.category}
          className="h-auto flex-wrap justify-start gap-1 rounded-lg bg-[var(--color-lavender)] p-1"
        >
          {CATEGORY_OPTIONS.map((category) => (
            <TabsTrigger
              key={category}
              value={category}
              id={`${categoryPanelId}-${category}`}
              aria-controls={categoryPanelId}
              className="data-[state=active]:bg-[var(--color-surface)] data-[state=active]:text-[var(--color-panel)]"
            >
              {copy.categories[category].label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div
        id={categoryPanelId}
        role="tabpanel"
        aria-labelledby={`${categoryPanelId}-${selectedCategory}`}
        tabIndex={0}
        className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]"
      >
        <section className="overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
          <div className="flex min-h-14 items-center justify-between gap-3 border-b border-[var(--color-border)] px-4">
            <div>
              <h2 className="text-base font-semibold text-[var(--color-panel)]">
                {selectedCategoryLabel}
              </h2>
              <p
                aria-live="polite"
                aria-atomic="true"
                className="text-xs text-[var(--color-text-muted)]"
              >
                {pageCopy.common.rowsCount(visibleStatuses.length)}
              </p>
            </div>
          </div>

          <Table aria-busy={isLoading} tabIndex={0} aria-label={selectedCategoryLabel}>
            <TableHeader>
              <TableRow className="h-11 bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-2)]">
                <TableHead className="w-[34%] px-4 text-[var(--color-text-muted)]">
                  {copy.columns.label}
                </TableHead>
                <TableHead className="text-[var(--color-text-muted)]">
                  {copy.columns.order}
                </TableHead>
                <TableHead className="text-[var(--color-text-muted)]">
                  {copy.columns.flags}
                </TableHead>
                <TableHead className="text-[var(--color-text-muted)]">
                  {copy.columns.category}
                </TableHead>
                <TableHead className="w-40 text-right text-[var(--color-text-muted)]">
                  {copy.columns.actions}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading &&
                Array.from({ length: 5 }, (_, index) => (
                  <TableRow key={index} className="h-16">
                    <TableCell className="px-4">
                      <div className="h-3 w-36 rounded bg-[var(--color-lavender)]" />
                    </TableCell>
                    <TableCell>
                      <div className="h-3 w-10 rounded bg-[var(--color-lavender)]" />
                    </TableCell>
                    <TableCell>
                      <div className="h-3 w-28 rounded bg-[var(--color-lavender)]" />
                    </TableCell>
                    <TableCell>
                      <div className="h-3 w-24 rounded bg-[var(--color-lavender)]" />
                    </TableCell>
                    <TableCell>
                      <div className="ml-auto h-8 w-32 rounded bg-[var(--color-lavender)]" />
                    </TableCell>
                  </TableRow>
                ))}

              {/* admin-load-failure-ok: StatusLoadErrorRow renders a LoadFailure with the retry */}
              {error && !isLoading && (
                <StatusLoadErrorRow
                  // admin-load-failure-ok: only the heading of the LoadFailure that StatusLoadErrorRow renders
                  message={`${copy.loadError}: ${adminErrorMessage(error, language) ?? ""}`}
                  error={error}
                  onRetry={() => void refetch()}
                />
              )}

              {!isLoading && !error && visibleStatuses.length === 0 && (
                <TableRow className="h-16">
                  <TableCell colSpan={5} className="px-4 text-[var(--color-text-muted)]">
                    {copy.tableEmpty}
                  </TableCell>
                </TableRow>
              )}

              {visibleStatuses.map((status) => {
                const color = getColorOption(status.color);
                const isDeletingCurrent =
                  deleteMutation.isPending && deleteMutation.variables?.id === status.id;

                return (
                  <TableRow
                    key={status.id}
                    data-state={form.id === status.id ? "selected" : undefined}
                    className="h-16"
                  >
                    <TableCell className="px-4">
                      <div className="flex items-center gap-3">
                        <span
                          className={`h-3 w-3 shrink-0 rounded-full ${
                            color?.swatchClassName ?? "bg-[var(--color-border)]"
                          }`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[var(--color-panel)]">
                            {status.labelZh}
                          </div>
                          <div className="truncate text-xs text-[var(--color-text-muted)]">
                            {status.labelEn} · {status.key}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-[var(--color-text-muted)]">
                      {status.sortOrder}
                    </TableCell>
                    <TableCell>
                      <div className="flex min-h-7 flex-wrap items-center gap-1.5">
                        <FlagBadge>
                          {status.isActive ? copy.flags.active : copy.flags.inactive}
                        </FlagBadge>
                        {status.isClosing && <FlagBadge>{copy.flags.closing}</FlagBadge>}
                        {status.isFinal && <FlagBadge>{copy.flags.final}</FlagBadge>}
                        {status.isSystem && (
                          <FlagBadge>
                            <Lock className="mr-1 h-3 w-3" />
                            {copy.flags.system}
                          </FlagBadge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-[var(--color-text-muted)]">
                      {copy.categories[status.category]?.shortLabel ?? status.category}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-w-16"
                          onClick={() => handleEdit(status)}
                        >
                          <Pencil className="h-4 w-4" />
                          {pageCopy.common.edit}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-w-20"
                          disabled={status.isSystem || deleteMutation.isPending}
                          onClick={() => handleDelete(status)}
                        >
                          {status.isSystem ? (
                            <Lock className="h-4 w-4" />
                          ) : (
                            <Trash2 className="h-4 w-4" />
                          )}
                          {isDeletingCurrent ? pageCopy.common.deleting : pageCopy.common.delete}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </section>

        <form
          className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
          onSubmit={handleSubmit}
        >
          <div className="flex min-h-9 items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[var(--color-panel)]">
                {isEditing ? copy.editStatus : copy.newStatus}
              </h2>
              {form.isSystem && (
                <>
                  <p className="text-xs text-[var(--color-text-muted)]">{copy.systemKeyLocked}</p>
                  <p className="text-xs text-[var(--color-text-muted)]">{copy.systemFlagsLocked}</p>
                </>
              )}
            </div>
            {isEditing && (
              <Button type="button" size="sm" variant="ghost" onClick={() => resetForm()}>
                <X className="h-4 w-4" />
                {pageCopy.common.clear}
              </Button>
            )}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="status-category">{copy.fields.category}</Label>
            <Select
              value={form.category}
              disabled={form.isSystem}
              onValueChange={(value) =>
                setForm((current) => ({
                  ...current,
                  category: value as CoordinatorStatusCategory,
                }))
              }
            >
              <SelectTrigger id="status-category" aria-label={copy.fields.category}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CATEGORY_OPTIONS.map((category) => (
                  <SelectItem key={category} value={category}>
                    {copy.categories[category].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="status-key">{copy.fields.key}</Label>
            <Input
              id="status-key"
              value={form.key}
              disabled={form.isSystem}
              aria-invalid={Boolean(visibleKeyError)}
              aria-describedby={visibleKeyError ? "status-key-error" : undefined}
              onChange={(event) => setForm((current) => ({ ...current, key: event.target.value }))}
              placeholder="screening"
            />
            <StatusFieldError id="status-key-error" message={visibleKeyError} />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
            <div className="grid gap-2">
              <Label htmlFor="status-label-zh">{copy.fields.chineseLabel}</Label>
              <Input
                id="status-label-zh"
                value={form.labelZh}
                aria-invalid={Boolean(visibleLabelZhError)}
                aria-describedby={visibleLabelZhError ? "status-label-zh-error" : undefined}
                onChange={(event) =>
                  setForm((current) => ({ ...current, labelZh: event.target.value }))
                }
              />
              <StatusFieldError id="status-label-zh-error" message={visibleLabelZhError} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="status-label-en">{copy.fields.englishLabel}</Label>
              <Input
                id="status-label-en"
                value={form.labelEn}
                aria-invalid={Boolean(visibleLabelEnError)}
                aria-describedby={visibleLabelEnError ? "status-label-en-error" : undefined}
                onChange={(event) =>
                  setForm((current) => ({ ...current, labelEn: event.target.value }))
                }
              />
              <StatusFieldError id="status-label-en-error" message={visibleLabelEnError} />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
            <div className="grid gap-2">
              <Label htmlFor="status-order">{copy.fields.sortOrder}</Label>
              <Input
                id="status-order"
                type="number"
                min={0}
                step={1}
                value={form.sortOrder}
                aria-invalid={Boolean(visibleSortOrderError)}
                aria-describedby={visibleSortOrderError ? "status-order-error" : undefined}
                onChange={(event) =>
                  setForm((current) => ({ ...current, sortOrder: event.target.value }))
                }
              />
              <StatusFieldError id="status-order-error" message={visibleSortOrderError} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="status-color">{copy.fields.color}</Label>
              <Select
                value={form.color}
                onValueChange={(value) => setForm((current) => ({ ...current, color: value }))}
              >
                <SelectTrigger id="status-color" aria-label={copy.fields.color}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {colorOptions.map((color) => (
                    <SelectItem key={color.value} value={color.value}>
                      <span className="flex items-center gap-2">
                        <span
                          className={`h-2.5 w-2.5 rounded-full ${color.swatchClassName}`}
                          aria-hidden="true"
                        />
                        {color.value in copy.colors
                          ? copy.colors[color.value as keyof typeof copy.colors]
                          : color.value}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-2">
            <label className="flex min-h-11 items-center justify-between gap-4 rounded-md border border-[var(--color-border)] px-3">
              <span className="text-sm font-medium text-[var(--color-panel)]">
                {copy.fields.active}
              </span>
              <Switch
                checked={form.isActive}
                disabled={form.isSystem}
                onCheckedChange={(checked) =>
                  setForm((current) => ({ ...current, isActive: checked }))
                }
                aria-label={copy.fields.active}
              />
            </label>
            <label className="flex min-h-11 items-center justify-between gap-4 rounded-md border border-[var(--color-border)] px-3">
              <span className="text-sm font-medium text-[var(--color-panel)]">
                {copy.fields.closing}
              </span>
              <Switch
                checked={form.isClosing}
                disabled={form.isSystem}
                onCheckedChange={(checked) =>
                  setForm((current) => ({ ...current, isClosing: checked }))
                }
                aria-label={copy.fields.closing}
              />
            </label>
            <label className="flex min-h-11 items-center justify-between gap-4 rounded-md border border-[var(--color-border)] px-3">
              <span className="text-sm font-medium text-[var(--color-panel)]">
                {copy.fields.final}
              </span>
              <Switch
                checked={form.isFinal}
                disabled={form.isSystem}
                onCheckedChange={(checked) =>
                  setForm((current) => ({ ...current, isFinal: checked }))
                }
                aria-label={copy.fields.final}
              />
            </label>
          </div>

          {saveMutation.error && (
            <p role="alert" className="text-sm text-[var(--color-error)]">
              {adminErrorMessage(saveMutation.error, language) ?? ""}
            </p>
          )}

          <Button type="submit" className="w-full" disabled={!canSave}>
            <Save className="h-4 w-4" />
            {saveMutation.isPending ? pageCopy.common.saving : copy.fields.saveStatus}
          </Button>
        </form>
      </div>
    </div>
  );
}
