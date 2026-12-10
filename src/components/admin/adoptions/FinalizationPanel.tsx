import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, Undo2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { adminErrorMessage } from "../../../lib/admin/session";
import type { StaffJointAdoption } from "../../../lib/adoptions/jointAdoption";
import type {
  AnimalMatchSummary,
  CoordinatorStatus,
  SuccessfulAdoption,
} from "../../../lib/adoptions/types";
import { Badge } from "../../ui/badge";
import type { AdminLanguage } from "../adminI18n";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { statusDisplayName, useAdminPageCopy } from "../adminPageCopy";
import { useAdminCopy } from "../i18n/copy";
import { ConfirmActionDialog } from "../ConfirmActionDialog";
import { requiredReasonDialog } from "../confirmActionState";
import { fetchCoordinatorJson } from "./api";
import {
  adoptionReturnRequest,
  canRecordAdoptionReturn,
  sendAdoptionReturn,
  type AdoptionReturnRequest,
} from "./adoptionReturn";
import {
  buildFinalizationPayload,
  filterStatusesByCategory,
  findApprovedMatches,
  findDefaultAdoptedOutcomeStatus,
  findJointApprovedMatches,
  finalizationIssues,
  isBeforeHomeVisit,
} from "./caseWorkflowLogic";
import type { FinalizationFormState, FinalizationIssue } from "./caseWorkflowLogic";
import { isCaseFinalized } from "./caseFinalization";
import { finalizationCopy } from "./copy";
import { adoptionFormatCopy } from "./formatCopy";

type FinalizationPanelProps = {
  caseId: string;
  matches: AnimalMatchSummary[];
  statuses: CoordinatorStatus[];
  successfulAdoption: SuccessfulAdoption | null;
  successfulAdoptions?: SuccessfulAdoption[];
  jointAdoption?: StaffJointAdoption | null;
  /** The case's current status, so finalising before the home visit is called out. */
  caseStatus?: CoordinatorStatus | null;
  onChanged?: () => Promise<void> | void;
};

/** Issues worth naming under their field; a missing value is covered by the generic hint. */
const FIELD_ISSUES = ["approvalDateInFuture", "pickupBeforeApproval", "invalidFee"] as const;
type FieldIssue = (typeof FIELD_ISSUES)[number];
function isFieldIssue(issue: FinalizationIssue): issue is FieldIssue {
  return (FIELD_ISSUES as readonly string[]).includes(issue);
}

type FinalizeResponse = {
  adoption: {
    id: string;
  };
};

function todayInputValue() {
  const now = new Date();
  const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return localNow.toISOString().slice(0, 10); // admin-format-ok: the date input's default value
}

function emptyForm(): FinalizationFormState {
  return {
    matchId: "",
    outcomeStatusId: "",
    caseNumber: "",
    adoptionFeeHkd: "",
    approvalDate: todayInputValue(),
    pickupDate: "",
  };
}

function matchLabel(match: AnimalMatchSummary, language: AdminLanguage) {
  return `${match.animalName || match.animalId} (${statusDisplayName(match.status, language)})`;
}

export function FinalizationPanel({
  caseId,
  matches,
  statuses,
  successfulAdoption,
  successfulAdoptions,
  jointAdoption,
  caseStatus,
  onChanged,
}: FinalizationPanelProps) {
  const { language } = useAdminPageCopy();
  const copy = useAdminCopy(finalizationCopy);
  const format = useAdminCopy(adoptionFormatCopy);
  const [form, setForm] = useState<FinalizationFormState>(() => emptyForm());
  const [returnId, setReturnId] = useState<string | null>(null);
  const [finalizeOpen, setFinalizeOpen] = useState(false);
  const placements = successfulAdoptions ?? (successfulAdoption ? [successfulAdoption] : []);
  const placementToReturn = placements.find((placement) => placement.id === returnId);
  const jointNames = jointAdoption?.kind === "joint" ? jointAdoption.animalNames.join(" / ") : null;
  // Only an unreturned placement locks the case; once every animal is back it can be finalised again.
  const finalized = isCaseFinalized(placements);
  const jointHistory =
    placements.length > 1 || placements.some((placement) => placement.jointPosition != null);

  const approvedMatches = useMemo(() => findApprovedMatches(matches), [matches]);
  const outcomeStatuses = useMemo(
    () => filterStatusesByCategory(statuses, "final_outcome"),
    [statuses],
  );
  const defaultOutcome = useMemo(() => findDefaultAdoptedOutcomeStatus(statuses), [statuses]);
  const selectedOutcome = outcomeStatuses.find((status) => status.id === form.outcomeStatusId);
  const selectedOutcomeIsAdopted = selectedOutcome?.key === "adopted";
  const pairMatches =
    jointAdoption?.kind === "joint"
      ? findJointApprovedMatches(approvedMatches, jointAdoption.animalIds)
      : [];
  const approvedMatchId = jointAdoption
    ? (pairMatches[0]?.id ?? "")
    : (approvedMatches.find((match) => match.id === form.matchId)?.id ??
      approvedMatches[0]?.id ??
      "");
  const payload = buildFinalizationPayload({ ...form, matchId: approvedMatchId });
  const issues = finalizationIssues(form, todayInputValue());
  const fieldIssues = new Set(issues.filter(isFieldIssue));
  const earlyStage = isBeforeHomeVisit(caseStatus?.key)
    ? copy.earlyStageWarning(caseStatus ? statusDisplayName(caseStatus, language) : "")
    : null;
  const finalizedAnimal =
    jointAdoption?.kind === "joint"
      ? jointAdoption.animalNames.join(" / ")
      : (() => {
          const match = approvedMatches.find((item) => item.id === approvedMatchId);
          return match ? match.animalName || match.animalId : "";
        })();

  useEffect(() => {
    setForm((currentForm) => {
      const currentMatchIsApproved = approvedMatches.some(
        (match) => match.id === currentForm.matchId,
      );
      const nextMatchId = currentMatchIsApproved
        ? currentForm.matchId
        : (approvedMatches[0]?.id ?? "");
      const nextOutcomeStatusId = currentForm.outcomeStatusId || defaultOutcome?.id || "";

      if (
        nextMatchId === currentForm.matchId &&
        nextOutcomeStatusId === currentForm.outcomeStatusId
      ) {
        return currentForm;
      }

      return {
        ...currentForm,
        matchId: nextMatchId,
        outcomeStatusId: nextOutcomeStatusId,
      };
    });
  }, [approvedMatches, defaultOutcome]);

  const finalizeMutation = useMutation<FinalizeResponse, Error, void>({
    mutationFn: () => {
      if (!payload || finalized || !selectedOutcomeIsAdopted) {
        throw new Error(copy.completeRequired);
      }

      return fetchCoordinatorJson<FinalizeResponse>(
        `/api/admin/adoptions/cases/${encodeURIComponent(caseId)}/finalize`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      );
    },
    onSuccess: async () => {
      await onChanged?.();
    },
  });

  // BUG-33: record that the adopted animal came back, so it can be adopted again.
  const returnMutation = useMutation<unknown, Error, AdoptionReturnRequest>({
    mutationFn: (request) => sendAdoptionReturn(request),
    onSuccess: async () => {
      await onChanged?.();
    },
  });

  const returnAnimalName = placementToReturn?.animalName || placementToReturn?.animalId;
  const namedReturn = jointHistory && returnAnimalName ? returnAnimalName : null;
  const returnAction = namedReturn ? copy.returnAnimal(namedReturn) : copy.recordReturn;
  const missingApprovedMatch = !approvedMatchId;
  const missingAdoptedOutcome = !defaultOutcome;
  const invalidSelectedOutcome = Boolean(selectedOutcome && !selectedOutcomeIsAdopted);
  const canFinalize =
    Boolean(payload) &&
    !finalized &&
    !missingApprovedMatch &&
    !missingAdoptedOutcome &&
    !invalidSelectedOutcome &&
    fieldIssues.size === 0 &&
    !finalizeMutation.isPending;
  const issueText = (issue: FieldIssue) =>
    fieldIssues.has(issue) ? (
      <p id={`final-issue-${issue}`} role="alert" className="text-xs text-[var(--color-error)]">
        {copy.issues[issue]}
      </p>
    ) : null;

  return (
    <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="flex min-h-14 items-center justify-between gap-3 border-b border-[var(--color-border)] px-4">
        <div>
          <h2 className="text-base font-semibold text-[var(--color-panel)]">{copy.title}</h2>
          <p className="text-xs text-[var(--color-text-muted)]">{copy.subtitle}</p>
        </div>
      </div>

      {placements.length ? (
        <div className="space-y-4 border-b border-[var(--color-border)] p-4 last:border-b-0">
          {jointHistory ? (
            <h3 className="font-semibold text-[var(--color-panel)]">{copy.jointPlacements}</h3>
          ) : null}
          {placements.map((successfulAdoption) => (
            <article
              key={successfulAdoption.id}
              className="grid gap-3 md:grid-cols-2 xl:grid-cols-4"
            >
              {jointHistory ? (
                <h4 className="font-semibold text-[var(--color-panel)] md:col-span-2 xl:col-span-4">
                  {successfulAdoption.animalName || successfulAdoption.animalId}
                </h4>
              ) : null}
              <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
                <div className="text-xs text-[var(--color-text-muted)]">{copy.caseNumber}</div>
                <div className="font-semibold text-[var(--color-panel)]">
                  {successfulAdoption.caseNumber}
                </div>
              </div>
              <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
                <div className="text-xs text-[var(--color-text-muted)]">{copy.approvalDate}</div>
                <div className="font-semibold text-[var(--color-panel)]">
                  {format.date(successfulAdoption.approvalDate)}
                </div>
              </div>
              <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
                <div className="text-xs text-[var(--color-text-muted)]">{copy.pickupDate}</div>
                <div className="font-semibold text-[var(--color-panel)]">
                  {format.date(successfulAdoption.pickupDate)}
                </div>
              </div>
              <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
                <div className="text-xs text-[var(--color-text-muted)]">{copy.adoptionFee}</div>
                <div className="font-semibold text-[var(--color-panel)]">
                  {format.money(successfulAdoption.adoptionFeeCents)}
                </div>
              </div>
              {successfulAdoption.returnedAt && (
                <>
                  <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
                    <div className="text-xs text-[var(--color-text-muted)]">{copy.returnedAt}</div>
                    <div className="font-semibold text-[var(--color-panel)]">
                      {format.date(successfulAdoption.returnedAt)}
                    </div>
                  </div>
                  <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 md:col-span-1 xl:col-span-3">
                    <div className="text-xs text-[var(--color-text-muted)]">
                      {copy.returnReason}
                    </div>
                    <div className="whitespace-pre-wrap font-semibold text-[var(--color-panel)]">
                      {successfulAdoption.returnReason}
                    </div>
                  </div>
                </>
              )}
              <div className="flex flex-wrap items-center gap-3 md:col-span-2 xl:col-span-4">
                <Badge
                  variant="outline"
                  className="border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-panel)]"
                >
                  <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                  {successfulAdoption.returnedAt ? copy.returned : copy.recorded}
                </Badge>
                {canRecordAdoptionReturn(successfulAdoption) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setReturnId(successfulAdoption.id)}
                    disabled={returnMutation.isPending}
                  >
                    <Undo2 className="h-4 w-4" />
                    {jointHistory
                      ? copy.returnAnimal(
                          successfulAdoption.animalName || successfulAdoption.animalId,
                        )
                      : copy.recordReturn}
                  </Button>
                )}
              </div>
            </article>
          ))}
          {/* required-reason: successful_adoption.return */}
          <ConfirmActionDialog
            open={Boolean(placementToReturn && canRecordAdoptionReturn(placementToReturn))}
            onOpenChange={(open) => {
              if (!open) setReturnId(null);
            }}
            title={returnAction}
            consequence={
              namedReturn ? copy.returnAnimalConsequence(namedReturn) : copy.returnConsequence
            }
            confirmLabel={returnAction}
            destructive
            reason={requiredReasonDialog}
            onConfirm={async (reason) => {
              if (!placementToReturn || !canRecordAdoptionReturn(placementToReturn)) return;
              const request = adoptionReturnRequest({
                successfulAdoptionId: placementToReturn.id,
                reason,
              });
              if (request) await returnMutation.mutateAsync(request);
            }}
          />
        </div>
      ) : null}
      {/* The finalisation form only while no placement is in force: the server refuses a second one. */}
      {finalized ? null : (
        <div className="space-y-4 p-4">
          {jointNames ? (
            <div>
              <p className="font-semibold text-[var(--color-panel)]">
                {copy.jointRequest(jointNames)}
              </p>
              <p className="text-sm text-[var(--color-text-muted)]">{copy.jointExplanation}</p>
            </div>
          ) : null}
          {(missingApprovedMatch || missingAdoptedOutcome || invalidSelectedOutcome) && (
            <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-sm text-[var(--color-panel)]">
              {jointAdoption?.kind === "invalid"
                ? copy.jointInvalid
                : missingApprovedMatch
                  ? jointAdoption
                    ? copy.jointMissing
                    : copy.missingApprovedMatch
                  : missingAdoptedOutcome
                    ? copy.missingAdoptedOutcome
                    : copy.invalidOutcome}
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
            {!jointAdoption ? (
              <div className="space-y-1.5">
                <Label htmlFor="final-match">{copy.approvedMatch}</Label>
                <Select
                  value={form.matchId}
                  onValueChange={(value) => setForm((current) => ({ ...current, matchId: value }))}
                  disabled={missingApprovedMatch}
                >
                  <SelectTrigger id="final-match" className="h-9">
                    <SelectValue placeholder={copy.chooseApprovedMatch} />
                  </SelectTrigger>
                  <SelectContent>
                    {approvedMatches.map((match) => (
                      <SelectItem key={match.id} value={match.id}>
                        {matchLabel(match, language)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="final-outcome">{copy.finalOutcome}</Label>
              <Select
                value={form.outcomeStatusId}
                onValueChange={(value) =>
                  setForm((current) => ({ ...current, outcomeStatusId: value }))
                }
              >
                <SelectTrigger id="final-outcome" className="h-9">
                  <SelectValue placeholder={copy.chooseOutcome} />
                </SelectTrigger>
                <SelectContent>
                  {outcomeStatuses.map((status) => (
                    <SelectItem key={status.id} value={status.id}>
                      {statusDisplayName(status, language)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="final-case-number">{copy.caseNumber}</Label>
              <Input
                id="final-case-number"
                value={form.caseNumber}
                onChange={(event) =>
                  setForm((current) => ({ ...current, caseNumber: event.target.value }))
                }
                className="h-9"
                placeholder="HK-2026-001"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="final-approval-date">{copy.approvalDate}</Label>
              <Input
                id="final-approval-date"
                type="date"
                value={form.approvalDate}
                onChange={(event) =>
                  setForm((current) => ({ ...current, approvalDate: event.target.value }))
                }
                max={todayInputValue()}
                aria-invalid={fieldIssues.has("approvalDateInFuture") || undefined}
                aria-describedby={
                  fieldIssues.has("approvalDateInFuture")
                    ? "final-issue-approvalDateInFuture"
                    : undefined
                }
                className="h-9"
              />
              {issueText("approvalDateInFuture")}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="final-pickup-date">{copy.pickupDate}</Label>
              <Input
                id="final-pickup-date"
                type="date"
                value={form.pickupDate}
                onChange={(event) =>
                  setForm((current) => ({ ...current, pickupDate: event.target.value }))
                }
                min={form.approvalDate || undefined}
                aria-invalid={fieldIssues.has("pickupBeforeApproval") || undefined}
                aria-describedby={
                  fieldIssues.has("pickupBeforeApproval")
                    ? "final-issue-pickupBeforeApproval"
                    : undefined
                }
                className="h-9"
              />
              {issueText("pickupBeforeApproval")}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="final-adoption-fee">
                {jointAdoption ? copy.jointFee : copy.adoptionFeeHkd}
              </Label>
              <Input
                id="final-adoption-fee"
                value={form.adoptionFeeHkd}
                onChange={(event) =>
                  setForm((current) => ({ ...current, adoptionFeeHkd: event.target.value }))
                }
                inputMode="decimal"
                aria-invalid={fieldIssues.has("invalidFee") || undefined}
                aria-describedby={
                  fieldIssues.has("invalidFee") ? "final-issue-invalidFee" : undefined
                }
                className="h-9"
                placeholder={copy.optional}
              />
              {issueText("invalidFee")}
            </div>
          </div>

          {finalizeMutation.error && (
            <p role="alert" className="text-sm text-[var(--color-error)]">
              {adminErrorMessage(finalizeMutation.error, language) ?? ""}
            </p>
          )}

          {earlyStage ? (
            <p
              role="status"
              className="rounded-md border border-[var(--color-warning)] bg-[var(--color-surface-2)] px-3 py-2 text-sm text-[var(--color-panel)]"
            >
              {earlyStage}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" onClick={() => setFinalizeOpen(true)} disabled={!canFinalize}>
              <CheckCircle2 className="h-4 w-4" />
              {jointAdoption ? copy.jointFinalize : copy.finalize}
            </Button>
            {!payload && fieldIssues.size === 0 && (
              <span className="text-xs text-[var(--color-text-muted)]">{copy.fillRequired}</span>
            )}
            {selectedOutcome && (
              <span className="text-xs text-[var(--color-text-muted)]">
                {copy.outcome}: {statusDisplayName(selectedOutcome, language)}
              </span>
            )}
          </div>
          <ConfirmActionDialog
            open={finalizeOpen}
            onOpenChange={setFinalizeOpen}
            title={jointNames ? copy.jointFinalize : copy.confirmTitle}
            consequence={[
              jointNames ? copy.jointConfirmation(jointNames) : "",
              copy.confirmConsequence(finalizedAnimal, form.caseNumber.trim()),
              earlyStage ?? "",
            ]
              .filter(Boolean)
              .join(copy.sentenceGap)}
            confirmLabel={jointNames ? copy.jointFinalize : copy.finalize}
            reason="none"
            onConfirm={async () => {
              await finalizeMutation.mutateAsync();
            }}
          />
        </div>
      )}
    </section>
  );
}
