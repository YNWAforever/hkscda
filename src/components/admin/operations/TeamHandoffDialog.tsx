import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { fetchAdminJson } from "../../../lib/admin/http";
import { adminErrorMessage } from "../../../lib/admin/session";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog";
import { coordinatorStatusesQuery } from "../adoptions/coordinatorStatusesQuery";
import { LoadFailure } from "../LoadFailure";
import { sponsorshipFollowupAssigneesQuery } from "../sponsorship/followupAssigneesQuery";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy } from "../i18n/copy";
import { BulkReview } from "../bulk/BulkReview";
import { FocusCompletion } from "../FocusCompletion";
import { teamCoverageCopy } from "./teamCoverageCopy";
import { coverageQueueHref, type HandoffSource } from "./teamCoverageLogic";
import type { CoverageDomainKind } from "../../../lib/operations/teamCoverage.server";

type BulkStatus = "pending" | "succeeded" | "skipped" | "conflict" | "failed";

type HandoffOperation = {
  operationId: string;
  assigneeUserId: string;
  createdAt: string;
  expiresAt: string;
  state: string;
  items: Array<{
    entityId: string;
    status: BulkStatus;
    reasonCode: string | null;
    beforeAssignee: string | null;
    afterAssignee: string | null;
  }>;
};

type AccessUser = { authUserId: string; email: string; role: string; status: string };
type Target = { authUserId: string; email: string };

const ENDPOINTS: Record<CoverageDomainKind, string> = {
  adoption: "/api/admin/adoptions/assignment-bulk",
  supporter: "/api/admin/supporters/assignment-bulk",
  sponsorship: "/api/admin/sponsorships/followup-bulk",
};

function isNoRecordsError(cause: unknown) {
  const code = cause && typeof cause === "object" && "code" in cause ? cause.code : null;
  const message = adminErrorMessage(cause, "en") ?? "";
  return code === "no_records" || /no records match/i.test(message);
}

export function TeamHandoffDialog({
  actorId,
  domain,
  source,
  sourceLabel,
  ownerLabels,
  nextGapLabel,
  onSwitchGap,
  onClose,
  onApplied,
}: {
  actorId: string;
  domain: CoverageDomainKind;
  source: HandoffSource;
  sourceLabel: string;
  ownerLabels: Record<string, string>;
  nextGapLabel: string | null;
  onSwitchGap?: () => void;
  onClose: () => void;
  onApplied: () => void;
}) {
  const copy = useAdminCopy(teamCoverageCopy);
  const { language } = useAdminLanguage();
  const mounted = useRef(true);
  const busyRef = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const accessUsers = useQuery({
    queryKey: ["admin-access-users", actorId],
    queryFn: ({ signal }) =>
      fetchAdminJson<{ users: AccessUser[] }>("/api/admin/access/users", { signal }, actorId),
    enabled: domain === "adoption",
  });
  const crmAssignees = useQuery({
    queryKey: ["crm-assignment-assignees", actorId],
    queryFn: ({ signal }) =>
      fetchAdminJson<{ assignees: Target[] }>(
        "/api/admin/supporters/assignment-assignees",
        { signal },
        actorId,
      ),
    enabled: domain === "supporter",
  });
  const sponsorshipAssignees = useQuery({
    ...sponsorshipFollowupAssigneesQuery,
    enabled: domain === "sponsorship",
  });
  const statuses = useQuery({
    ...coordinatorStatusesQuery,
    enabled: domain === "adoption",
  });

  const targets: Target[] =
    domain === "adoption"
      ? (accessUsers.data?.users ?? [])
          .filter(
            (user) => user.status === "active" && (user.role === "staff" || user.role === "admin"),
          )
          .map((user) => ({ authUserId: user.authUserId, email: user.email }))
      : domain === "supporter"
        ? (crmAssignees.data?.assignees ?? []).map((user) => ({
            authUserId: user.authUserId,
            email: user.email,
          }))
        : (sponsorshipAssignees.data?.assignees ?? []).map((user) => ({
            authUserId: user.authUserId,
            email: user.email,
          }));
  const targetsLoading =
    domain === "adoption"
      ? accessUsers.isLoading
      : domain === "supporter"
        ? crmAssignees.isLoading
        : sponsorshipAssignees.isLoading;
  const targetsFailed =
    domain === "adoption"
      ? accessUsers.isError
      : domain === "supporter"
        ? crmAssignees.isError
        : sponsorshipAssignees.isError;
  const stages =
    domain === "adoption"
      ? (statuses.data?.statuses ?? []).filter(
          (status) =>
            status.category === "adoption_case" &&
            status.isActive &&
            !status.isClosing &&
            !status.isFinal,
        )
      : [];

  const [targetId, setTargetId] = useState("");
  const [stageId, setStageId] = useState("");
  const [minAgeDays, setMinAgeDays] = useState(0);
  const [operation, setOperation] = useState<HandoffOperation | null>(null);
  const [hasApplied, setHasApplied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const endpoint = ENDPOINTS[domain];
  const domainCopy = copy.domains[domain];

  const adoptionReady =
    domain !== "adoption" ||
    (Boolean(stageId) && Number.isInteger(minAgeDays) && minAgeDays >= 0 && minAgeDays <= 3650);
  const previewDisabled =
    busy ||
    !targetId ||
    targetsLoading ||
    targetsFailed ||
    !adoptionReady ||
    (domain === "adoption" && statuses.isLoading);

  function resetPreview() {
    if (busyRef.current) return;
    setOperation(null);
    setHasApplied(false);
    setError("");
  }

  async function preview() {
    if (busyRef.current || previewDisabled) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setOperation(null);
    setHasApplied(false);
    try {
      const sourceOwners =
        source.kind === "owner"
          ? [source.ownerId]
          : source.kind === "inactive"
            ? [...source.ownerIds].sort()
            : [];
      const includeUnassigned = source.kind === "unassigned";
      const digestInput = JSON.stringify({
        domain,
        sourceOwners,
        includeUnassigned,
        assigneeUserId: targetId,
        ...(domain === "adoption" ? { statusId: stageId, minAgeDays } : {}),
      });
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(digestInput));
      const filterHash = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      const body =
        domain === "adoption"
          ? {
              action: "handoff_preview",
              source: { owners: sourceOwners, includeUnassigned },
              assigneeUserId: targetId,
              statusId: stageId,
              minAgeDays,
              filterHash,
            }
          : {
              action: "handoff_preview",
              source: { owners: sourceOwners, includeUnassigned },
              assigneeUserId: targetId,
              filterHash,
            };
      const result = await fetchAdminJson<HandoffOperation>(
        endpoint,
        { method: "POST", body: JSON.stringify(body) },
        actorId,
      );
      if (!mounted.current) return;
      setOperation(result);
      setHasApplied(false);
    } catch (cause) {
      if (!mounted.current) return;
      setError(isNoRecordsError(cause) ? copy.dialog.noRecords : copy.dialog.previewFailed);
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function reloadOperation() {
    if (!operation || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await fetchAdminJson<HandoffOperation>(
        endpoint + "?operationId=" + encodeURIComponent(operation.operationId),
        {},
        actorId,
      );
      if (!mounted.current) return;
      setOperation(result);
      if (result.items.some((item) => item.status !== "pending")) setHasApplied(true);
    } catch {
      if (mounted.current) setError(copy.dialog.reloadFailed);
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function apply() {
    if (!operation || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    let refreshed: HandoffOperation | null = null;
    try {
      refreshed = await fetchAdminJson<HandoffOperation>(
        endpoint,
        {
          method: "POST",
          body: JSON.stringify({ action: "apply", operationId: operation.operationId }),
        },
        actorId,
      );
      if (mounted.current) {
        setOperation(refreshed);
        setHasApplied(true);
      }
    } catch {
      if (mounted.current) setError(copy.dialog.applyFailed);
      try {
        refreshed = await fetchAdminJson<HandoffOperation>(
          endpoint + "?operationId=" + encodeURIComponent(operation.operationId),
          {},
          actorId,
        );
        if (mounted.current && refreshed) {
          setOperation(refreshed);
          if (refreshed.items.some((item) => item.status !== "pending")) setHasApplied(true);
        }
      } catch {
        /* Keep the current snapshot; the operator can reload. */
      }
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
      onApplied();
    }
  }

  const pending = operation?.items.filter((item) => item.status === "pending").length ?? 0;
  const completed = Boolean(operation && hasApplied && pending === 0);
  const succeeded = operation?.items.filter((item) => item.status === "succeeded").length ?? 0;
  const skipped = operation?.items.filter((item) => item.status === "skipped").length ?? 0;
  const conflict = operation?.items.filter((item) => item.status === "conflict").length ?? 0;
  const failed = operation?.items.filter((item) => item.status === "failed").length ?? 0;
  const targetLabel = targets.find((user) => user.authUserId === targetId)?.email ?? targetId;
  const labelFor = (id: string | null) =>
    id
      ? (ownerLabels[id] ?? targets.find((user) => user.authUserId === id)?.email ?? id)
      : copy.dialog.unassigned;
  const targetQueueHref = targetId
    ? coverageQueueHref(domain, { owner: { userId: targetId } })
    : undefined;
  const sourceQueueHref =
    source.kind === "unassigned"
      ? coverageQueueHref(domain, { owner: "unassigned" })
      : source.kind === "owner"
        ? coverageQueueHref(domain, { owner: { userId: source.ownerId } })
        : undefined;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busyRef.current) onClose();
      }}
    >
      <DialogContent
        closeLabel={copy.dialog.close}
        className="max-h-[90vh] w-[calc(100%-1rem)] max-w-2xl overflow-y-auto p-4 sm:p-6"
      >
        <DialogHeader>
          <DialogTitle>{copy.dialog.title(domainCopy.label, sourceLabel)}</DialogTitle>
          <DialogDescription>{copy.dialog.intro}</DialogDescription>
        </DialogHeader>
        {completed && operation ? (
          <div className="space-y-3">
            <FocusCompletion
              message={copy.dialog.completedMessage(succeeded, skipped, conflict, failed)}
              detail={copy.dialog.completedDetail}
              nextHref={targetQueueHref}
              nextLabel={copy.dialog.openTargetQueue(targetLabel)}
              onBack={onClose}
              backLabel={copy.dialog.backToCoverage}
              viewHref={sourceQueueHref}
              viewLabel={sourceQueueHref ? copy.dialog.viewSourceQueue : undefined}
              focusKey={`${operation.operationId}:${succeeded}:${pending}`}
            />
            {onSwitchGap && nextGapLabel ? (
              <Button type="button" variant="outline" className="min-h-11" onClick={onSwitchGap}>
                {copy.dialog.nextOwner(nextGapLabel)}
              </Button>
            ) : null}
            <div className="flex justify-end">
              <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
                {copy.dialog.close}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                {copy.dialog.target}
                <select
                  aria-label={copy.dialog.target}
                  className="mt-1 min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3"
                  disabled={busy}
                  value={targetId}
                  onChange={(event) => {
                    setTargetId(event.target.value);
                    resetPreview();
                  }}
                >
                  <option value="">{copy.dialog.chooseTarget}</option>
                  {targets.map((user) => (
                    <option key={user.authUserId} value={user.authUserId}>
                      {user.email}
                    </option>
                  ))}
                </select>
              </label>
              {domain === "adoption" ? (
                <label className="block text-sm">
                  {copy.dialog.stage}
                  <select
                    aria-label={copy.dialog.stage}
                    className="mt-1 min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3"
                    disabled={busy || statuses.isLoading}
                    value={stageId}
                    onChange={(event) => {
                      setStageId(event.target.value);
                      resetPreview();
                    }}
                  >
                    <option value="">{copy.dialog.chooseStage}</option>
                    {stages.map((status) => (
                      <option key={status.id} value={status.id}>
                        {language === "zh" ? status.labelZh : status.labelEn}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {domain === "adoption" ? (
                <label className="block text-sm">
                  {copy.dialog.minAgeDays}
                  <input
                    type="number"
                    min={0}
                    max={3650}
                    step={1}
                    aria-label={copy.dialog.minAgeDays}
                    className="mt-1 min-h-11 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3"
                    disabled={busy}
                    value={minAgeDays}
                    onChange={(event) => {
                      setMinAgeDays(Number(event.target.value));
                      resetPreview();
                    }}
                  />
                </label>
              ) : null}
            </div>
            {domain === "adoption" && accessUsers.isError ? (
              <LoadFailure
                error={accessUsers.error}
                onRetry={() => void accessUsers.refetch()}
                title={copy.dialog.loadTargetsFailed}
              />
            ) : null}
            {domain === "supporter" && crmAssignees.isError ? (
              <LoadFailure
                error={crmAssignees.error}
                onRetry={() => void crmAssignees.refetch()}
                title={copy.dialog.loadTargetsFailed}
              />
            ) : null}
            {domain === "sponsorship" && sponsorshipAssignees.isError ? (
              <LoadFailure
                error={sponsorshipAssignees.error}
                onRetry={() => void sponsorshipAssignees.refetch()}
                title={copy.dialog.loadTargetsFailed}
              />
            ) : null}
            {domain === "adoption" && statuses.isError ? (
              <LoadFailure
                error={statuses.error}
                onRetry={() => void statuses.refetch()}
                title={copy.dialog.loadStagesFailed}
              />
            ) : null}
            {!targetsLoading && !targetsFailed && targets.length === 0 ? (
              <p role="status" className="text-sm text-[var(--color-warning)]">
                {copy.dialog.noTargets}
              </p>
            ) : null}
            {domain === "adoption" ? (
              <p className="text-xs text-[var(--color-text-muted)]">
                {copy.domains.adoption.stageHint}
              </p>
            ) : null}
            <p className="text-xs text-[var(--color-text-muted)]">{copy.dialog.previewHint}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                className="min-h-11"
                disabled={previewDisabled}
                onClick={() => void preview()}
              >
                {busy ? copy.dialog.previewing : copy.dialog.preview}
              </Button>
              {operation ? (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={busy}
                  onClick={() => void reloadOperation()}
                >
                  {copy.dialog.reload}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={busy}
                onClick={onClose}
              >
                {copy.dialog.close}
              </Button>
            </div>
            {error ? (
              <p role="alert" className="text-sm text-[var(--color-error)]">
                {error}
              </p>
            ) : null}
            {operation ? (
              <BulkReview
                key={operation.operationId}
                title={copy.dialog.reviewTitle(targetLabel, operation.items.length)}
                operationId={operation.operationId}
                expiresAt={operation.expiresAt}
                items={operation.items.map((item) => ({
                  entityId: item.entityId,
                  status: item.status,
                  reasonCode: item.reasonCode,
                  before: labelFor(item.beforeAssignee),
                  after: labelFor(item.afterAssignee),
                }))}
                busy={busy}
                onApply={() => void apply()}
              />
            ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
