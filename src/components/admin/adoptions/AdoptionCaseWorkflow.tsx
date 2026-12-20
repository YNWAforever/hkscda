import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import { AdminApiError, adminErrorMessage } from "../../../lib/admin/session";
import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import {
  ADOPTION_WORKFLOW_PROGRESS_STAGES,
  adoptionApprovalReady,
  adoptionWorkflowStage,
  approvedCaseStatus,
  assessmentNextCaseStatuses,
  completedFollowupStatus,
  nextStageAfterAssignment,
  nextOpenFollowup,
  recommendedNextCaseStatus,
  workflowProgressIndex,
} from "../../../lib/adoptions/adoptionWorkflow";
import type { AdoptionCaseDetail, CoordinatorStatus } from "../../../lib/adoptions/types";
import { readStaffJointAdoption } from "../../../lib/adoptions/jointAdoption";
import { futureDueIso } from "../../../lib/adoptions/caseFocus";
import { cn } from "../../../lib/utils";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { Textarea } from "../../ui/textarea";
import { statusDisplayName, useAdminPageCopy } from "../adminPageCopy";
import { useBreadcrumbRecordName } from "../adminBreadcrumbRecord";
import { ConfirmActionDialog } from "../ConfirmActionDialog";
import { FocusCompletion } from "../FocusCompletion";
import { RecordMoreActions } from "../RecordMoreActions";
import { requiredReasonDialog } from "../confirmActionState";
import { useAdminCopy } from "../i18n/copy";
import { formatAdminDateTime } from "../i18n/format";
import { LoadFailure } from "../LoadFailure";
import { StatusBadge } from "../StatusBadge";
import { fetchCoordinatorJson } from "./api";
import { CaseAssignment } from "./CaseAssignment";
import {
  assessmentFieldsFromRecord,
  assessmentFormIssue,
  assessmentPayload,
  emptyAssessmentFields,
  type CaseAssessmentFields,
} from "./assessmentForm";
import { caseFinalizationSummary } from "./caseFinalization";
import { caseRecordHref, readCaseWorkflowReturn } from "./caseReturnState";
import { formatFallback } from "./caseWorkflowLogic";
import { coordinatorStatusesQuery } from "./coordinatorStatusesQuery";
import { FinalizationPanel } from "./FinalizationPanel";
import { FinalizedCaseSummary } from "./FinalizedCaseSummary";
import { MatchPanel } from "./MatchPanel";
import { TaskPanel } from "./TaskPanel";
import { adoptionWorkflowCopy } from "./adoptionWorkflowCopy";

type CaseDetailResponse = { case: AdoptionCaseDetail };
type WorkflowCopy = (typeof adoptionWorkflowCopy)["zh"];

function Facts({ items }: { items: Array<{ label: string; value: ReactNode }> }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {items.map((item) => (
        <div key={item.label} className="rounded-md border border-[var(--color-border)] p-3">
          <dt className="text-xs text-[var(--color-text-muted)]">{item.label}</dt>
          <dd className="mt-1 break-words text-sm text-[var(--color-panel)]">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function formatUnknownValue(value: unknown, copy: WorkflowCopy): string {
  if (value === null || value === undefined) return copy.noData;
  if (typeof value === "string") return formatFallback(value);
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? copy.yes : copy.no;
  if (Array.isArray(value)) {
    return value.length === 0
      ? copy.noData
      : value.map((item) => formatUnknownValue(item, copy)).join(", ");
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function RecordSummary({ title, record }: { title: string; record: Record<string, unknown> }) {
  const copy = useAdminCopy(adoptionWorkflowCopy);
  const entries = Object.entries(record ?? {});
  return (
    <div className="rounded-md border border-[var(--color-border)]">
      <div className="border-b border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
        {title}
      </div>
      {entries.length === 0 ? (
        <p className="p-3 text-sm text-[var(--color-text-muted)]">{copy.noData}</p>
      ) : (
        <dl className="grid gap-2 p-3 sm:grid-cols-2">
          {entries.map(([key, value]) => (
            <div key={key}>
              <dt className="text-xs text-[var(--color-text-muted)]">{key}</dt>
              <dd className="break-words text-sm text-[var(--color-panel)]">
                {formatUnknownValue(value, copy)}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function statusName(status: CoordinatorStatus, language: "zh" | "en") {
  return statusDisplayName(status, language);
}

export function AdoptionCaseWorkflow({ caseId }: { caseId: string }) {
  const copy = useAdminCopy(adoptionWorkflowCopy);
  const { language, pageCopy } = useAdminPageCopy();
  const currentSearch = typeof window === "undefined" ? "" : window.location.search;
  const returnInfo = useMemo(() => readCaseWorkflowReturn(currentSearch), [currentSearch]);
  const fullCaseHref = useMemo(
    () => caseRecordHref(caseId, currentSearch, { guided: false }),
    [caseId, currentSearch],
  );
  const queryClient = useQueryClient();
  const identity = useQuery(adminIdentityQueryOptions());
  const role = identity.data?.admin.role;
  const canReadCase = role === "admin" || role === "staff";
  const caseQuery = useQuery<CaseDetailResponse, Error>({
    queryKey: ["adoption-case", caseId],
    enabled: canReadCase,
    queryFn: () =>
      fetchCoordinatorJson<CaseDetailResponse>(
        `/api/admin/adoptions/cases/${encodeURIComponent(caseId)}`,
      ),
  });
  const statusesQuery = useQuery({ ...coordinatorStatusesQuery, enabled: canReadCase });
  const [message, setMessage] = useState("");
  const [completion, setCompletion] = useState<{
    message: string;
    detail?: string;
    at: number;
  } | null>(null);
  const actionInFlight = useRef(false);
  const [assigning, setAssigning] = useState(false);
  const [assessmentNextId, setAssessmentNextId] = useState("");
  const [assessmentFields, setAssessmentFields] =
    useState<CaseAssessmentFields>(emptyAssessmentFields);
  const [assessmentLoadedKey, setAssessmentLoadedKey] = useState("");
  const [assessmentError, setAssessmentError] = useState("");
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [due, setDue] = useState("");
  const [dueError, setDueError] = useState("");
  const [approveOpen, setApproveOpen] = useState(false);
  const [followupsOpen, setFollowupsOpen] = useState(false);

  const admin = identity.data?.admin;
  const adoptionCase = caseQuery.data?.case;
  const statuses = useMemo(() => statusesQuery.data?.statuses ?? [], [statusesQuery.data]);
  useBreadcrumbRecordName(adoptionCase?.applicantName);

  const stage =
    role && adoptionCase ? adoptionWorkflowStage({ role, adoptionCase }) : ("hidden" as const);
  const nextAssignedStage =
    role && adoptionCase ? nextStageAfterAssignment({ role, adoptionCase }) : ("hidden" as const);
  const progressIndex = workflowProgressIndex(stage);
  const nextFollowup = useMemo(
    () => (adoptionCase ? nextOpenFollowup(adoptionCase.followups) : null),
    [adoptionCase],
  );
  const nextStatus = useMemo(
    () => (adoptionCase ? recommendedNextCaseStatus(statuses, adoptionCase.status) : null),
    [adoptionCase, statuses],
  );
  const assessmentStatuses = useMemo(
    () => (adoptionCase ? assessmentNextCaseStatuses(statuses, adoptionCase.status) : []),
    [adoptionCase, statuses],
  );
  const completedStatus = useMemo(() => completedFollowupStatus(statuses), [statuses]);
  const approvedStatus = useMemo(() => approvedCaseStatus(statuses), [statuses]);
  const jointAdoption = readStaffJointAdoption(
    adoptionCase?.preferences,
    adoptionCase?.publicAdoption?.animalPreferences,
    adoptionCase?.publicAdoption?.questionnaire,
  );
  const matchReady =
    adoptionCase != null && jointAdoption?.kind !== "invalid"
      ? adoptionApprovalReady(
          adoptionCase.matches,
          jointAdoption?.kind === "joint" ? jointAdoption.animalIds : null,
        )
      : false;

  async function invalidateCase() {
    await Promise.all(
      [
        ["adoption-case"],
        ["adoption-cases"],
        ["adoption-case-focus"],
        ["admin-task-overview"],
        ["coordinator-tasks"],
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
  }

  async function announceAfterRefresh(
    format: (stageLabel: string, guidance: string) => string,
    changed: string,
  ) {
    await invalidateCase();
    const updated = queryClient.getQueryData<CaseDetailResponse>(["adoption-case", caseId])?.case;
    setMessage("");
    if (updated && role) {
      const nextStage = adoptionWorkflowStage({ role, adoptionCase: updated });
      setCompletion({
        message: changed,
        detail: format(copy.stages[nextStage], copy.guidance[nextStage]),
        at: Date.now(),
      });
    } else {
      setCompletion({ message: changed, at: Date.now() });
    }
  }

  async function postStatus(status: CoordinatorStatus, note: string | undefined, success: string) {
    await fetchCoordinatorJson(`/api/admin/adoptions/cases/${encodeURIComponent(caseId)}/status`, {
      method: "POST",
      body: JSON.stringify({ statusId: status.id, ...(note ? { note } : {}) }),
    });
    await announceAfterRefresh(copy.savedNextStep, success);
  }

  async function patchTask(taskId: string, body: Record<string, string>) {
    await fetchCoordinatorJson(`/api/admin/adoptions/tasks/${encodeURIComponent(taskId)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    await announceAfterRefresh(copy.savedNextStep, copy.followupSaved);
  }

  const [pending, setPending] = useState(false);
  useEffect(() => {
    setMessage("");
    setScheduleOpen(false);
    setDue("");
    setDueError("");
    setAssessmentError("");
    setApproveOpen(false);
  }, [stage, caseId]);
  useEffect(() => {
    setCompletion(null);
    actionInFlight.current = false;
  }, [caseId]);
  useEffect(() => {
    setAssessmentNextId(
      assessmentStatuses.some((status) => status.id === assessmentNextId)
        ? assessmentNextId
        : (assessmentStatuses[0]?.id ?? ""),
    );
  }, [assessmentNextId, assessmentStatuses]);
  useEffect(() => {
    if (stage === "followup") setFollowupsOpen(!nextFollowup);
  }, [nextFollowup, stage]);
  useEffect(() => {
    if (!adoptionCase) return;
    const key = `${adoptionCase.id}:${adoptionCase.assessmentRevision ?? 0}`;
    if (key === assessmentLoadedKey) return;
    setAssessmentFields(assessmentFieldsFromRecord(adoptionCase.assessment));
    setAssessmentLoadedKey(key);
  }, [adoptionCase, assessmentLoadedKey]);

  async function runAction(action: () => Promise<void>) {
    if (pending || actionInFlight.current) return;
    actionInFlight.current = true;
    setPending(true);
    setMessage("");
    setCompletion(null);
    try {
      await action();
    } catch (error) {
      setMessage(workflowErrorMessage(error));
    } finally {
      actionInFlight.current = false;
      setPending(false);
    }
  }

  function workflowErrorMessage(error: unknown) {
    if (error instanceof AdminApiError && error.code === "assessment_conflict") {
      return copy.staleAssessment;
    }
    return adminErrorMessage(error, language) ?? copy.failed;
  }

  const loading =
    identity.isLoading ||
    (canReadCase &&
      (caseQuery.isLoading ||
        statusesQuery.isLoading ||
        (!adoptionCase && !caseQuery.error) ||
        (!statusesQuery.data && !statusesQuery.error)));
  if (loading) {
    return (
      <p role="status" className="p-6">
        {copy.loading}
      </p>
    );
  }
  if (role && !canReadCase) {
    return (
      <div className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">
        <a href="/admin/tasks" className="inline-flex min-h-11 items-center underline">
          {copy.backToTasks}
        </a>
        <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
          <h1 className="text-xl font-semibold">{copy.stages.hidden}</h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">{copy.guidance.hidden}</p>
        </section>
      </div>
    );
  }
  if (identity.error) {
    return <LoadFailure error={identity.error} onRetry={() => void identity.refetch()} />;
  }
  if (caseQuery.error) {
    return <LoadFailure error={caseQuery.error} onRetry={() => void caseQuery.refetch()} />;
  }
  if (statusesQuery.error) {
    return <LoadFailure error={statusesQuery.error} onRetry={() => void statusesQuery.refetch()} />;
  }
  if (!adoptionCase || !role) {
    return (
      <p role="alert" className="p-6">
        {copy.failed}
      </p>
    );
  }

  const applicantFacts = [
    { label: copy.name, value: adoptionCase.applicantName },
    { label: copy.phone, value: formatFallback(adoptionCase.applicantPhone) },
    { label: copy.email, value: formatFallback(adoptionCase.applicantEmail) },
    { label: copy.address, value: formatFallback(adoptionCase.applicantAddress) },
    { label: copy.housingType, value: formatFallback(adoptionCase.housingType) },
    { label: copy.familySize, value: adoptionCase.familySize ?? copy.noData },
    { label: copy.existingPets, value: formatFallback(adoptionCase.existingPets) },
    {
      label: copy.animalType,
      value:
        pageCopy.animalTypes[adoptionCase.animalType as keyof typeof pageCopy.animalTypes] ??
        formatFallback(adoptionCase.animalType),
    },
    { label: copy.requestedAnimal, value: formatFallback(adoptionCase.requestedAnimalName) },
  ];

  const factsGrid = (
    <Facts
      items={[
        {
          label: copy.currentStatus,
          value: <StatusBadge status={adoptionCase.status} />,
        },
        {
          label: copy.submitted,
          value: formatAdminDateTime(adoptionCase.createdAt, language),
        },
      ]}
    />
  );

  const setAssessmentField = (key: keyof CaseAssessmentFields, value: string) => {
    setAssessmentFields((current) => ({ ...current, [key]: value }));
    setAssessmentError("");
  };
  const assessmentStep = (
    <div className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          const issue = assessmentFormIssue(assessmentFields);
          if (issue) {
            setAssessmentError(
              issue === "summary" ? copy.assessmentSummaryRequired : copy.noAssessmentNote,
            );
            return;
          }
          const target = assessmentStatuses.find((status) => status.id === assessmentNextId);
          if (!target) return;
          setAssessmentError("");
          void runAction(async () => {
            const payload = assessmentPayload(assessmentFields);
            await fetchCoordinatorJson(
              `/api/admin/adoptions/cases/${encodeURIComponent(caseId)}/assessment`,
              {
                method: "POST",
                body: JSON.stringify({
                  statusId: target.id,
                  expectedRevision: adoptionCase.assessmentRevision ?? 0,
                  ...payload,
                }),
              },
            );
            await announceAfterRefresh(copy.savedNextStep, copy.assessmentSaved);
          });
        }}
      >
        <div className="grid gap-2">
          <Label htmlFor="workflow-assessment-summary">
            {copy.assessmentSummary} <span className="text-[var(--color-error)]">*</span>
          </Label>
          <Textarea
            id="workflow-assessment-summary"
            value={assessmentFields.summary}
            onChange={(event) => setAssessmentField("summary", event.target.value)}
            placeholder={copy.assessmentSummaryPlaceholder}
            disabled={pending}
            required
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="workflow-assessment-home">
              {copy.homeEnvironment}{" "}
              <span className="text-xs font-normal text-[var(--color-text-muted)]">
                · {copy.optionalField}
              </span>
            </Label>
            <Textarea
              id="workflow-assessment-home"
              value={assessmentFields.homeEnvironment}
              onChange={(event) => setAssessmentField("homeEnvironment", event.target.value)}
              placeholder={copy.homeEnvironmentPlaceholder}
              disabled={pending}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="workflow-assessment-household">
              {copy.householdAgreement}{" "}
              <span className="text-xs font-normal text-[var(--color-text-muted)]">
                · {copy.optionalField}
              </span>
            </Label>
            <Textarea
              id="workflow-assessment-household"
              value={assessmentFields.householdAgreement}
              onChange={(event) => setAssessmentField("householdAgreement", event.target.value)}
              placeholder={copy.householdAgreementPlaceholder}
              disabled={pending}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="workflow-assessment-pets">
              {copy.petExperience}{" "}
              <span className="text-xs font-normal text-[var(--color-text-muted)]">
                · {copy.optionalField}
              </span>
            </Label>
            <Textarea
              id="workflow-assessment-pets"
              value={assessmentFields.petExperience}
              onChange={(event) => setAssessmentField("petExperience", event.target.value)}
              placeholder={copy.petExperiencePlaceholder}
              disabled={pending}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="workflow-assessment-care">
              {copy.carePlan}{" "}
              <span className="text-xs font-normal text-[var(--color-text-muted)]">
                · {copy.optionalField}
              </span>
            </Label>
            <Textarea
              id="workflow-assessment-care"
              value={assessmentFields.carePlan}
              onChange={(event) => setAssessmentField("carePlan", event.target.value)}
              placeholder={copy.carePlanPlaceholder}
              disabled={pending}
            />
          </div>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="workflow-next-status">{copy.assessmentNext}</Label>
          <Select
            value={assessmentNextId}
            onValueChange={setAssessmentNextId}
            disabled={assessmentStatuses.length === 0 || pending}
          >
            <SelectTrigger id="workflow-next-status" className="h-11">
              <SelectValue placeholder={copy.noNextStage} />
            </SelectTrigger>
            <SelectContent>
              {assessmentStatuses.map((status) => (
                <SelectItem key={status.id} value={status.id}>
                  {statusName(status, language)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="workflow-assessment-note">
            {copy.assessmentNote} <span className="text-[var(--color-error)]">*</span>
          </Label>
          <Textarea
            id="workflow-assessment-note"
            value={assessmentFields.note}
            onChange={(event) => setAssessmentField("note", event.target.value)}
            placeholder={copy.assessmentNotePlaceholder}
            disabled={pending}
            aria-describedby="workflow-assessment-note-hint"
            required
          />
          <p id="workflow-assessment-note-hint" className="text-xs text-[var(--color-text-muted)]">
            {copy.assessmentSavedHint}
          </p>
          {assessmentError && (
            <p role="alert" className="text-sm text-[var(--color-error)]">
              {assessmentError}
            </p>
          )}
        </div>
        {assessmentStatuses.length === 0 && <p className="text-sm">{copy.noNextStage}</p>}
        <Button
          type="submit"
          disabled={
            pending ||
            assessmentStatuses.length === 0 ||
            !assessmentFields.summary.trim() ||
            !assessmentFields.note.trim()
          }
        >
          {copy.saveAssessmentAction}
        </Button>
      </form>
      <div className="grid gap-3 lg:grid-cols-2">
        <RecordSummary title={copy.preferences} record={adoptionCase.preferences} />
        <RecordSummary title={copy.assessment} record={adoptionCase.assessment} />
      </div>
    </div>
  );

  const reviewStep = (
    <div className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
      <Facts items={applicantFacts} />
      <div className="rounded-md border border-[var(--color-border)] p-3">
        <div className="text-xs text-[var(--color-text-muted)]">{copy.reason}</div>
        <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--color-panel)]">
          {formatFallback(adoptionCase.reason)}
        </p>
      </div>
      {nextStatus ? (
        <Button
          type="button"
          disabled={pending}
          onClick={() => void runAction(() => postStatus(nextStatus, undefined, copy.reviewSaved))}
        >
          {copy.reviewAction}
        </Button>
      ) : (
        <p className="text-sm">{copy.noNextStage}</p>
      )}
    </div>
  );

  const followupStep = (
    <div className="space-y-4">
      <div className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
        {nextFollowup ? (
          <>
            <h3 className="text-lg font-semibold">{nextFollowup.title}</h3>
            <p className="text-sm text-[var(--color-text-muted)]">
              {nextFollowup.dueAt
                ? copy.due(formatAdminDateTime(nextFollowup.dueAt, language))
                : copy.noData}{" "}
              · {copy.priority(pageCopy.priority[nextFollowup.priority] ?? nextFollowup.priority)}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={pending || !completedStatus}
                onClick={() => {
                  if (!completedStatus) return;
                  void runAction(() =>
                    patchTask(nextFollowup.id, {
                      statusId: completedStatus.id,
                      completedAt: new Date().toISOString(),
                    }),
                  );
                }}
              >
                {copy.completeFollowup}
              </Button>
              {!scheduleOpen && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => setScheduleOpen(true)}
                >
                  {copy.reschedule}
                </Button>
              )}
            </div>
            {!completedStatus && <p className="text-sm">{copy.noCompletedStatus}</p>}
            {scheduleOpen && (
              <form
                className="space-y-3 rounded-lg border border-[var(--color-border)] p-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  const iso = futureDueIso(due);
                  if (!iso) {
                    setDueError(copy.invalidDue);
                    return;
                  }
                  setDueError("");
                  void runAction(async () => {
                    await patchTask(nextFollowup.id, { dueAt: iso });
                    setScheduleOpen(false);
                  });
                }}
              >
                <Label htmlFor="workflow-task-due">{copy.dueLabel}</Label>
                <Input
                  id="workflow-task-due"
                  type="datetime-local"
                  value={due}
                  onChange={(event) => setDue(event.target.value)}
                />
                {dueError && <p role="alert">{dueError}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={pending}>
                    {copy.saveDue}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => {
                      setScheduleOpen(false);
                      setDueError("");
                    }}
                  >
                    {copy.cancel}
                  </Button>
                </div>
              </form>
            )}
          </>
        ) : (
          <div className="space-y-3">
            <p className="text-sm">{copy.noOpenFollowup}</p>
            {assessmentStep}
          </div>
        )}
      </div>
      <details
        className="rounded-lg border border-[var(--color-border)] p-4"
        open={followupsOpen}
        onToggle={(event) => setFollowupsOpen(event.currentTarget.open)}
      >
        <summary className="min-h-11 cursor-pointer font-medium">{copy.allFollowups}</summary>
        <div className="mt-3">
          <TaskPanel
            tasks={adoptionCase.followups}
            statuses={statuses}
            defaultLinks={{ adoptionCaseId: caseId }}
            onChanged={invalidateCase}
          />
        </div>
      </details>
    </div>
  );

  const matchingStep = (
    <div className="space-y-3">
      <MatchPanel
        caseId={caseId}
        matches={adoptionCase.matches}
        statuses={statuses}
        caseStatus={adoptionCase.status}
        locked={false}
        onChanged={invalidateCase}
      />
      {jointAdoption?.kind === "invalid" ? (
        <p className="text-sm text-[var(--color-text-muted)]">{copy.invalidJoint}</p>
      ) : adoptionCase.status.key === "matching" && matchReady && approvedStatus ? (
        <Button type="button" disabled={pending} onClick={() => setApproveOpen(true)}>
          {copy.approveCase}
        </Button>
      ) : (
        <p className="text-sm text-[var(--color-text-muted)]">
          {!approvedStatus
            ? copy.noApprovedStatus
            : jointAdoption?.kind === "joint"
              ? copy.needJointMatch
              : copy.needApprovedMatch}
        </p>
      )}
    </div>
  );

  const adoptionStep = (
    <FinalizationPanel
      caseId={caseId}
      matches={adoptionCase.matches}
      statuses={statuses}
      successfulAdoption={adoptionCase.successfulAdoption}
      successfulAdoptions={adoptionCase.successfulAdoptions}
      jointAdoption={jointAdoption}
      caseStatus={adoptionCase.status}
      onChanged={invalidateCase}
    />
  );

  const completedStep = (
    <div className="space-y-3">
      {(() => {
        const summary = caseFinalizationSummary(adoptionCase);
        return summary.finalized ? (
          <FinalizedCaseSummary
            summary={summary}
            caseStatus={adoptionCase.status}
            statuses={statuses}
          />
        ) : (
          <p className="text-sm">{copy.guidance.completed}</p>
        );
      })()}
    </div>
  );

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">
      <a
        href={
          returnInfo.focusQueue || returnInfo.hasFilterContext
            ? returnInfo.filteredHref
            : "/admin/tasks"
        }
        className="inline-flex min-h-11 items-center underline"
      >
        {returnInfo.focusQueue || returnInfo.hasFilterContext ? copy.backToQueue : copy.backToTasks}
      </a>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <p className="text-sm font-medium text-[var(--color-primary)]">{copy.nextStep}</p>
          <h1 className="text-2xl font-bold text-[var(--color-panel)]">
            {adoptionCase.applicantName}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--color-text-muted)]">
            <StatusBadge status={adoptionCase.status} />
            <span>{formatFallback(adoptionCase.requestedAnimalName)}</span>
          </div>
        </div>
        <RecordMoreActions label={copy.moreActions}>
          <Button
            type="button"
            variant="outline"
            onClick={() => void caseQuery.refetch()}
            disabled={caseQuery.isFetching}
          >
            {copy.refresh}
          </Button>
        </RecordMoreActions>
      </div>
      {message && (
        <p role="alert" className="text-sm text-[var(--color-error)]">
          {message}
        </p>
      )}
      {completion && (
        <FocusCompletion
          message={completion.message}
          detail={completion.detail}
          focusKey={completion.at}
          nextHref={returnInfo.focusHref ?? undefined}
          backHref={
            returnInfo.focusQueue || returnInfo.hasFilterContext
              ? returnInfo.filteredHref
              : undefined
          }
          viewHref={fullCaseHref}
        />
      )}

      <section aria-labelledby="workflow-stage-title" className="space-y-3">
        {progressIndex !== null && (
          <nav aria-label={copy.progressLabel}>
            <ol className="flex list-none gap-2 overflow-x-auto pb-1">
              {ADOPTION_WORKFLOW_PROGRESS_STAGES.map((progressStage, index) => {
                const current = index === progressIndex;
                const done = index < progressIndex;
                return (
                  <li
                    key={progressStage}
                    aria-current={current ? "step" : undefined}
                    className={cn(
                      "shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium",
                      current
                        ? "border-[var(--color-primary)] bg-[var(--color-primary-highlight)] text-[var(--color-primary)]"
                        : done
                          ? "border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-panel)]"
                          : "border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)]",
                    )}
                  >
                    <span className="tabular-nums">{index + 1}.</span> {copy.stages[progressStage]}
                  </li>
                );
              })}
            </ol>
          </nav>
        )}
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
          <h2 id="workflow-stage-title" className="text-xl font-semibold">
            {copy.stages[stage]}
          </h2>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">{copy.guidance[stage]}</p>
        </div>
        {stage === "hidden" && <p role="status">{copy.guidance.hidden}</p>}
        {stage === "waiting_assignment" && <p>{copy.guidance.waiting_assignment}</p>}
        {stage === "closed" && <p>{copy.guidance.closed}</p>}
        {stage === "assign" && (
          <div className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <dl className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-[var(--color-border)] p-3">
                <dt className="text-xs text-[var(--color-text-muted)]">{copy.currentCaseStage}</dt>
                <dd className="mt-1">
                  <StatusBadge status={adoptionCase.status} />
                </dd>
              </div>
              <div className="rounded-md border border-[var(--color-border)] p-3">
                <dt className="text-xs text-[var(--color-text-muted)]">{copy.requestedAnimal}</dt>
                <dd className="mt-1 text-sm text-[var(--color-panel)]">
                  {formatFallback(adoptionCase.requestedAnimalName)}
                </dd>
              </div>
              <div className="rounded-md border border-[var(--color-border)] p-3 sm:col-span-2">
                <dt className="text-xs text-[var(--color-text-muted)]">
                  {copy.nextAfterAssignment}
                </dt>
                <dd className="mt-1 text-sm font-semibold text-[var(--color-panel)]">
                  {copy.stages[nextAssignedStage]}
                </dd>
                <dd className="mt-1 text-sm text-[var(--color-text-muted)]">
                  {copy.guidance[nextAssignedStage]}
                </dd>
              </div>
            </dl>
            <Button type="button" onClick={() => setAssigning(true)}>
              {copy.assignAction}
            </Button>
          </div>
        )}
        {stage === "review" && reviewStep}
        {stage === "assessment" && assessmentStep}
        {stage === "followup" && followupStep}
        {stage === "matching" && matchingStep}
        {stage === "adoption" && !adoptionCase.assignedTo && role === "admin" && (
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <Button type="button" onClick={() => setAssigning(true)}>
              {copy.assignAction}
            </Button>
          </div>
        )}
        {stage === "adoption" && adoptionStep}
        {stage === "completed" && completedStep}
      </section>

      <details className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
        <summary className="min-h-11 cursor-pointer font-semibold">{copy.supportingInfo}</summary>
        <div className="mt-4 space-y-4">
          {factsGrid}
          <Facts items={applicantFacts} />
          <RecordSummary title={copy.assessment} record={adoptionCase.assessment} />
          <RecordSummary title={copy.preferences} record={adoptionCase.preferences} />
          <a href={fullCaseHref} className="inline-flex min-h-11 items-center underline">
            {copy.openFullCase}
          </a>
        </div>
      </details>

      {assigning && admin?.authUserId && (
        <CaseAssignment
          item={adoptionCase}
          actor={admin.authUserId}
          onClose={(saved, ownerLabel) => {
            setAssigning(false);
            if (saved) {
              void announceAfterRefresh(
                (stageLabel, guidance) =>
                  copy.assignmentHandoff(ownerLabel ?? copy.aCoordinator, stageLabel, guidance),
                copy.assignmentSaved,
              );
            }
          }}
        />
      )}
      {approvedStatus && (
        <ConfirmActionDialog
          open={approveOpen}
          onOpenChange={setApproveOpen}
          title={copy.approveCaseTitle}
          consequence={copy.approveCaseConsequence}
          confirmLabel={copy.approveCase}
          reason={requiredReasonDialog}
          onConfirm={async (reason) => {
            if (pending || actionInFlight.current) throw new Error(copy.failed);
            actionInFlight.current = true;
            setPending(true);
            setMessage("");
            setCompletion(null);
            try {
              await postStatus(approvedStatus, reason ?? "", copy.stageSaved);
            } catch (error) {
              setMessage(workflowErrorMessage(error));
              throw error;
            } finally {
              actionInFlight.current = false;
              setPending(false);
            }
          }}
        />
      )}
    </div>
  );
}
