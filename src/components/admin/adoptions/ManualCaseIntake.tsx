import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";

import type {
  CoordinatorStatus,
  CoordinatorTaskContactChannel,
  CoordinatorTaskPriority,
  ManualCaseIdentityCandidate,
} from "../../../lib/adoptions/types";
import { adminErrorMessage } from "../../../lib/admin/session";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Checkbox } from "../../ui/checkbox";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { Textarea } from "../../ui/textarea";
import { bilingualStatusName, statusDisplayName, useAdminPageCopy } from "../adminPageCopy";
import { LoadFailure } from "../LoadFailure";
import { fetchCoordinatorJson } from "./api";
import { MatchableAnimalSelect } from "./MatchableAnimalSelect";
import {
  buildIdentitySearchParams,
  buildManualCasePayload,
  canSearchIdentity,
  candidateContactPrefill,
  codedManualIntakeErrorMessage,
  intakeCaseStatuses,
  intakeIdentity,
  manualIntakeIssues,
  type ManualAdopterProfileForm,
  type ManualCaseForm,
  type ManualCaseIdentityForm,
  type ManualInitialTaskForm,
  type ManualIntakeField,
} from "./manualIntakeLogic";

/** Where each blocking issue is fixed, so the first one can take focus. */
const ISSUE_FIELD_IDS: Record<ManualIntakeField, string> = {
  identity: "manual-intake-identity-search",
  initialStatus: "manual-case-status",
  animalType: "manual-animal-type",
  applicantName: "manual-applicant-name",
  applicantPhone: "manual-applicant-phone",
  taskStatus: "manual-task-status",
  taskTitle: "manual-task-title",
};

type StatusesResponse = {
  statuses: CoordinatorStatus[];
};

type IdentitySearchResponse = {
  candidates: ManualCaseIdentityCandidate[];
  total: number;
};

type ManualCaseCreateResponse = {
  case: {
    id: string;
  };
  supporterId: string;
  adopterProfileId: string;
  taskId: string | null;
};

type IdentityMode = ManualCaseIdentityForm["kind"];

const ANIMAL_TYPE_OPTIONS = ["cat", "dog"] as const;

const PRIORITY_OPTIONS: CoordinatorTaskPriority[] = ["low", "normal", "high", "urgent"];

const CONTACT_CHANNEL_OPTIONS: CoordinatorTaskContactChannel[] = [
  "phone",
  "whatsapp",
  "email",
  "in_person",
  "internal",
];

const CASE_STATUS_ENDPOINT = "/api/admin/adoptions/statuses?category=adoption_case";
const FOLLOWUP_STATUS_ENDPOINT = "/api/admin/adoptions/statuses?category=followup";
const INTAKE_CASES_ENDPOINT = "/api/admin/adoptions/intake/cases";

function emptyCaseForm(): ManualCaseForm {
  return {
    initialStatusId: "",
    requestedAnimalId: "",
    animalType: "cat",
    applicantName: "",
    applicantPhone: "",
    applicantEmail: "",
    applicantAddress: "",
    housingType: "",
    familySize: "",
    existingPets: "",
    reason: "",
    preferenceNotes: "",
  };
}

function emptyInitialTaskForm(): ManualInitialTaskForm {
  return {
    enabled: false,
    statusId: "",
    title: "",
    taskType: "followup",
    priority: "normal",
    dueAt: "",
    assignedTo: "",
    volunteer: "",
    contactChannel: "",
    remarks: "",
  };
}

function FormSection({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="border-b border-[var(--color-border)] px-4 py-3">
        <h2 className="text-base font-semibold text-[var(--color-panel)]">{title}</h2>
        {subtitle && <p className="text-xs text-[var(--color-text-muted)]">{subtitle}</p>}
      </div>
      <div className="space-y-4 p-4">{children}</div>
    </section>
  );
}

function Field({
  id,
  label,
  error,
  required,
  children,
}: {
  id: string;
  label: string;
  /** Shown under the control; the control points at it with aria-describedby. */
  error?: string | null;
  /** Marks the label, so staff see what blocks the case before they try. */
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs font-medium text-[var(--color-panel)]">
        {label}
        {required && (
          <span aria-hidden="true" className="text-[var(--color-error)]">
            {" "}
            *
          </span>
        )}
      </Label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-xs text-[var(--color-error)]">
          {error}
        </p>
      )}
    </div>
  );
}

function InlineAlert({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="rounded-md border border-[var(--color-error)] bg-[var(--color-surface-2)] px-3 py-2 text-sm text-[var(--color-error)]"
    >
      {children}
    </div>
  );
}

function statusLabel(
  status: CoordinatorStatus | undefined,
  language: ReturnType<typeof useAdminPageCopy>["language"],
  notSelected: string,
) {
  if (!status) return notSelected;
  return statusDisplayName(status, language);
}

function activeStatuses(statuses: CoordinatorStatus[] | undefined) {
  return (statuses ?? []).filter((status) => status.isActive);
}

function CandidateBadge({ candidate }: { candidate: ManualCaseIdentityCandidate }) {
  const { pageCopy } = useAdminPageCopy();
  const copy = pageCopy.manualIntake;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge
        variant="outline"
        className="border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-panel)]"
      >
        {candidate.kind === "adopter" ? copy.adopterProfile : copy.supporter}
      </Badge>
      {candidate.isBlacklisted && (
        <Badge
          variant="outline"
          className="border-[var(--color-error)] bg-[var(--color-surface-2)] text-[var(--color-error)]"
        >
          {copy.blacklisted}
        </Badge>
      )}
    </div>
  );
}

function StatusSelect({
  id,
  statuses,
  value,
  onChange,
  placeholder,
  disabled,
  invalid,
}: {
  id: string;
  statuses: CoordinatorStatus[];
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const { language } = useAdminPageCopy();

  return (
    <Select value={value} onValueChange={onChange} disabled={disabled || statuses.length === 0}>
      <SelectTrigger
        id={id}
        className="h-9"
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${id}-error` : undefined}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {statuses.map((status) => (
          <SelectItem key={status.id} value={status.id}>
            {bilingualStatusName(status, language)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ReviewItem({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2">
      <div className="text-xs font-medium text-[var(--color-text-muted)]">{label}</div>
      <div className="mt-1 text-sm font-semibold text-[var(--color-panel)]">{value}</div>
    </div>
  );
}

function displayCandidateContact(candidate: ManualCaseIdentityCandidate, noContact: string) {
  const parts = [candidate.phone, candidate.email].filter(Boolean);
  return parts.length ? parts.join(" · ") : noContact;
}

export function ManualCaseIntake() {
  const { language, pageCopy } = useAdminPageCopy();
  const copy = pageCopy.manualIntake;
  const navigate = useNavigate();
  const [identitySearch, setIdentitySearch] = useState("");
  const [identitySearchPage, setIdentitySearchPage] = useState(1);
  const [identityMode, setIdentityMode] = useState<IdentityMode>("new_supporter");
  const [selectedCandidate, setSelectedCandidate] = useState<ManualCaseIdentityCandidate | null>(
    null,
  );
  const [existingSupporterId, setExistingSupporterId] = useState("");
  const [existingAdopterProfileId, setExistingAdopterProfileId] = useState("");
  const [recordLanguage, setRecordLanguage] = useState<"zh-HK" | "en">("zh-HK");
  const [adopterNames, setAdopterNames] = useState<
    Pick<ManualAdopterProfileForm, "nameEnglish" | "nameChinese">
  >({ nameEnglish: "", nameChinese: "" });
  const [caseForm, setCaseForm] = useState<ManualCaseForm>(emptyCaseForm);
  const [initialTask, setInitialTask] = useState<ManualInitialTaskForm>(emptyInitialTaskForm);
  // Field notes appear once a create was tried, then follow the fields as staff fix them.
  const [attempted, setAttempted] = useState(false);
  const failureRef = useRef<HTMLDivElement>(null);

  const searchText = identitySearch.trim();
  const identitySearchParams = useMemo(
    () => buildIdentitySearchParams({ q: searchText, page: identitySearchPage }),
    [searchText, identitySearchPage],
  );

  const caseStatusesQuery = useQuery<StatusesResponse, Error>({
    queryKey: ["manual-intake-statuses", "adoption_case"],
    queryFn: () => fetchCoordinatorJson<StatusesResponse>(CASE_STATUS_ENDPOINT),
  });

  const followupStatusesQuery = useQuery<StatusesResponse, Error>({
    queryKey: ["manual-intake-statuses", "followup"],
    queryFn: () => fetchCoordinatorJson<StatusesResponse>(FOLLOWUP_STATUS_ENDPOINT),
    enabled: initialTask.enabled,
  });

  const identitySearchQuery = useQuery<IdentitySearchResponse, Error>({
    queryKey: ["manual-intake-identity-search", identitySearchParams.toString()],
    queryFn: () =>
      fetchCoordinatorJson<IdentitySearchResponse>(
        `/api/admin/adoptions/intake/identity-search?${identitySearchParams}`,
      ),
    enabled: canSearchIdentity(searchText),
  });

  const createCaseMutation = useMutation<ManualCaseCreateResponse, Error, ManualCaseIdentityForm>({
    mutationFn: (identity) =>
      fetchCoordinatorJson<ManualCaseCreateResponse>(INTAKE_CASES_ENDPOINT, {
        method: "POST",
        body: JSON.stringify(
          buildManualCasePayload({
            identity,
            caseForm,
            initialTask: initialTask.enabled ? initialTask : undefined,
          }),
        ),
      }),
    onSuccess: (result) => {
      void navigate({ to: "/admin/applications/$id", params: { id: result.case.id } });
    },
  });

  const caseStatuses = useMemo(
    () => intakeCaseStatuses(caseStatusesQuery.data?.statuses),
    [caseStatusesQuery.data?.statuses],
  );
  const followupStatuses = useMemo(
    () => activeStatuses(followupStatusesQuery.data?.statuses),
    [followupStatusesQuery.data?.statuses],
  );
  const identityCandidates = identitySearchQuery.data?.candidates ?? [];
  const identitySearchTotalPages = Math.max(
    1,
    Math.ceil((identitySearchQuery.data?.total ?? 0) / 10),
  );
  const selectedCaseStatus = caseStatuses.find((status) => status.id === caseForm.initialStatusId);
  const selectedTaskStatus = followupStatuses.find((status) => status.id === initialTask.statusId);

  useEffect(() => {
    if (caseForm.initialStatusId || !caseStatuses[0]) return;
    setCaseForm((current) => ({ ...current, initialStatusId: caseStatuses[0].id }));
  }, [caseForm.initialStatusId, caseStatuses]);

  useEffect(() => {
    if (!initialTask.enabled || initialTask.statusId || !followupStatuses[0]) return;
    setInitialTask((current) => ({ ...current, statusId: followupStatuses[0].id }));
  }, [followupStatuses, initialTask.enabled, initialTask.statusId]);

  function updateCaseField<K extends keyof ManualCaseForm>(key: K, value: ManualCaseForm[K]) {
    setCaseForm((current) => ({ ...current, [key]: value }));
  }

  function updateTaskField<K extends keyof ManualInitialTaskForm>(
    key: K,
    value: ManualInitialTaskForm[K],
  ) {
    setInitialTask((current) => ({ ...current, [key]: value }));
  }

  function selectCandidate(candidate: ManualCaseIdentityCandidate) {
    setSelectedCandidate(candidate);
    const contact = candidateContactPrefill(candidate);
    setCaseForm((current) => ({
      ...current,
      applicantName: current.applicantName || candidate.displayName,
      applicantPhone: current.applicantPhone || contact.phone,
      applicantEmail: current.applicantEmail || contact.email,
    }));

    if (candidate.kind === "adopter" && candidate.adopterProfileId) {
      setIdentityMode("existing_adopter");
      setExistingAdopterProfileId(candidate.adopterProfileId);
      setExistingSupporterId(candidate.supporterId ?? "");
      return;
    }

    if (candidate.supporterId) {
      setIdentityMode("existing_supporter");
      setExistingSupporterId(candidate.supporterId);
      setExistingAdopterProfileId("");
    }
  }

  function useNewSupporter() {
    setIdentityMode("new_supporter");
    setSelectedCandidate(null);
    setExistingSupporterId("");
    setExistingAdopterProfileId("");
    // The search text is usually the person's name: start the applicant block from it.
    setCaseForm((current) => ({
      ...current,
      applicantName: current.applicantName || searchText,
    }));
  }

  const identity = intakeIdentity(
    {
      mode: identityMode,
      existingSupporterId,
      existingAdopterProfileId,
      language: recordLanguage,
      adopterNames,
    },
    caseForm,
  );
  const liveIssues = manualIntakeIssues(identity, caseForm, initialTask);
  const issues = attempted ? liveIssues : [];
  const issueText = (field: ManualIntakeField) =>
    issues.includes(field) ? copy.validations[field] : null;
  const invalidProps = (field: ManualIntakeField) =>
    issues.includes(field)
      ? { "aria-invalid": true, "aria-describedby": `${ISSUE_FIELD_IDS[field]}-error` }
      : {};

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempted(true);
    createCaseMutation.reset();
    const first = liveIssues[0];
    if (first || !identity) {
      // The submit buttons sit at the top and bottom of a long form: take staff to the field.
      const element = first ? document.getElementById(ISSUE_FIELD_IDS[first]) : null;
      element?.scrollIntoView({ block: "center" });
      element?.focus({ preventScroll: true });
      return;
    }
    createCaseMutation.mutate(identity);
  }

  const identityReview =
    identityMode === "new_supporter"
      ? caseForm.applicantName.trim() || copy.newSupporter
      : selectedCandidate?.displayName || copy.existingIdentity;
  const serverFailure =
    codedManualIntakeErrorMessage(createCaseMutation.error, copy.serverErrors) ??
    adminErrorMessage(createCaseMutation.error, language);
  const isSubmitting = createCaseMutation.isPending;

  useEffect(() => {
    if (serverFailure) failureRef.current?.scrollIntoView({ block: "center" });
  }, [serverFailure]);

  return (
    // noValidate: one pattern for every field (a note under it), not the browser's own bubbles.
    <form className="space-y-5 p-6" onSubmit={handleSubmit} noValidate>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-panel)]">{copy.title}</h1>
          <p className="text-sm text-[var(--color-text-muted)]">{copy.subtitle}</p>
        </div>
        <Button type="submit" disabled={isSubmitting || caseStatuses.length === 0}>
          {isSubmitting ? copy.creating : copy.createCase}
        </Button>
      </div>

      {caseStatusesQuery.error && (
        <LoadFailure
          error={caseStatusesQuery.error}
          onRetry={() => void caseStatusesQuery.refetch()}
          title={`${copy.loadCaseStatusesError}: ${adminErrorMessage(caseStatusesQuery.error, language) ?? ""}`}
        />
      )}
      {followupStatusesQuery.error && initialTask.enabled && (
        <LoadFailure
          error={followupStatusesQuery.error}
          onRetry={() => void followupStatusesQuery.refetch()}
          title={`${copy.loadFollowupStatusesError}: ${adminErrorMessage(followupStatusesQuery.error, language) ?? ""}`}
        />
      )}
      <FormSection title={copy.identity} subtitle={copy.identitySubtitle}>
        <div className="grid gap-3 lg:grid-cols-[minmax(260px,1fr)_auto]">
          <Field
            id="manual-intake-identity-search"
            label={copy.identitySearch}
            error={issueText("identity")}
          >
            <Input
              id="manual-intake-identity-search"
              value={identitySearch}
              onChange={(event) => {
                setIdentitySearch(event.target.value);
                setIdentitySearchPage(1);
              }}
              className="h-9"
              placeholder={copy.identityPlaceholder}
              {...invalidProps("identity")}
            />
          </Field>
          <div className="flex items-end">
            <Button type="button" variant="outline" onClick={useNewSupporter}>
              {copy.createNewSupporter}
            </Button>
          </div>
        </div>

        {searchText && !canSearchIdentity(searchText) && (
          <p className="text-sm text-[var(--color-text-muted)]">{copy.identitySearchTooShort}</p>
        )}

        {identitySearchQuery.error && canSearchIdentity(searchText) && (
          <LoadFailure
            error={identitySearchQuery.error}
            onRetry={() => void identitySearchQuery.refetch()}
            title={`${copy.searchIdentitiesError}: ${adminErrorMessage(identitySearchQuery.error, language) ?? ""}`}
          />
        )}

        {canSearchIdentity(searchText) && !identitySearchQuery.error && (
          <div className="rounded-md border border-[var(--color-border)]">
            <div className="flex min-h-11 items-center justify-between border-b border-[var(--color-border)] px-3">
              <div className="text-sm font-medium text-[var(--color-panel)]">
                {copy.searchResults}
              </div>
              <div
                aria-live="polite"
                aria-atomic="true"
                className="text-xs text-[var(--color-text-muted)]"
              >
                {identitySearchQuery.isFetching
                  ? copy.searching
                  : pageCopy.common.searchMatches(identitySearchQuery.data?.total ?? 0)}
              </div>
            </div>
            <div className="divide-y divide-[var(--color-border)]">
              {!identitySearchQuery.isFetching && identityCandidates.length === 0 && (
                <div className="px-3 py-3 text-sm text-[var(--color-text-muted)]">
                  {copy.noIdentityMatched}
                </div>
              )}
              {identityCandidates.map((candidate) => (
                <Button
                  key={`${candidate.kind}-${candidate.adopterProfileId ?? candidate.supporterId}`}
                  type="button"
                  variant="ghost"
                  className="h-auto w-full justify-between rounded-none px-3 py-3 text-left whitespace-normal"
                  onClick={() => selectCandidate(candidate)}
                >
                  <span>
                    <span className="block font-medium text-[var(--color-panel)]">
                      {candidate.displayName}
                    </span>
                    <span className="block text-xs font-normal text-[var(--color-text-muted)]">
                      {displayCandidateContact(candidate, pageCopy.common.noContact)}
                    </span>
                  </span>
                  <CandidateBadge candidate={candidate} />
                </Button>
              ))}
            </div>
            {identitySearchTotalPages > 1 && (
              <div className="flex items-center justify-end gap-2 border-t border-[var(--color-border)] px-3 py-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={identitySearchPage <= 1 || identitySearchQuery.isFetching}
                  onClick={() => setIdentitySearchPage((page) => Math.max(1, page - 1))}
                >
                  {pageCopy.common.previous}
                </Button>
                <span className="text-xs text-[var(--color-text-muted)]">
                  {pageCopy.common.pageOf(identitySearchPage, identitySearchTotalPages)}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={
                    identitySearchPage >= identitySearchTotalPages || identitySearchQuery.isFetching
                  }
                  onClick={() => setIdentitySearchPage((page) => page + 1)}
                >
                  {pageCopy.common.next}
                </Button>
              </div>
            )}
          </div>
        )}

        <div className="grid gap-3 lg:grid-cols-3">
          <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2 lg:col-span-1">
            <div className="text-xs font-medium text-[var(--color-text-muted)]">
              {copy.currentIdentity}
            </div>
            <div className="mt-1 text-sm font-semibold text-[var(--color-panel)]">
              {identityReview}
            </div>
            <div className="mt-2">
              <Badge
                variant="outline"
                className="border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-panel)]"
              >
                {pageCopy.identityModes[identityMode]}
              </Badge>
            </div>
          </div>

          {/* The person's name, phone, email, address and household size are entered once,
              in the case details below; a new record and the adopter profile are built from them. */}
          {identityMode !== "existing_adopter" && (
            <div className="grid gap-3 lg:col-span-2 md:grid-cols-3">
              <Field id="manual-adopter-name-zh" label={copy.fields.adopterChineseName}>
                <Input
                  id="manual-adopter-name-zh"
                  value={adopterNames.nameChinese ?? ""}
                  onChange={(event) =>
                    setAdopterNames((current) => ({ ...current, nameChinese: event.target.value }))
                  }
                  className="h-9"
                />
              </Field>
              <Field id="manual-adopter-name-en" label={copy.fields.adopterEnglishName}>
                <Input
                  id="manual-adopter-name-en"
                  value={adopterNames.nameEnglish ?? ""}
                  onChange={(event) =>
                    setAdopterNames((current) => ({ ...current, nameEnglish: event.target.value }))
                  }
                  className="h-9"
                />
              </Field>
              {identityMode === "new_supporter" && (
                <Field id="manual-record-language" label={copy.fields.language}>
                  <Select
                    value={recordLanguage}
                    onValueChange={(value) => setRecordLanguage(value as "zh-HK" | "en")}
                  >
                    <SelectTrigger id="manual-record-language" className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="zh-HK">{copy.fields.chinese}</SelectItem>
                      <SelectItem value="en">{copy.fields.english}</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              )}
            </div>
          )}
        </div>
      </FormSection>

      <FormSection title={copy.fields.caseDetails} subtitle={copy.fields.caseDetailsSubtitle}>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Field
            id="manual-case-status"
            label={copy.fields.initialStatus}
            error={issueText("initialStatus")}
            required
          >
            <StatusSelect
              id="manual-case-status"
              statuses={caseStatuses}
              value={caseForm.initialStatusId}
              onChange={(value) => updateCaseField("initialStatusId", value)}
              placeholder={
                caseStatusesQuery.isLoading ? pageCopy.common.loading : copy.chooseStatus
              }
              invalid={issues.includes("initialStatus")}
            />
          </Field>
          <Field id="manual-requested-animal" label={copy.fields.requestedAnimal}>
            <MatchableAnimalSelect
              id="manual-requested-animal"
              value={caseForm.requestedAnimalId ?? ""}
              noneLabel={copy.fields.noAnimal}
              onChange={(animalId, animal) =>
                setCaseForm((current) => ({
                  ...current,
                  requestedAnimalId: animalId,
                  // The animal settles the type, so staff need not pick it twice.
                  animalType:
                    animal && (ANIMAL_TYPE_OPTIONS as readonly string[]).includes(animal.type)
                      ? animal.type
                      : current.animalType,
                }))
              }
            />
          </Field>
          <Field
            id="manual-animal-type"
            label={copy.fields.animalType}
            error={issueText("animalType")}
            required
          >
            <Select
              value={caseForm.animalType}
              onValueChange={(value) => updateCaseField("animalType", value)}
            >
              <SelectTrigger
                id="manual-animal-type"
                className="h-9"
                {...invalidProps("animalType")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ANIMAL_TYPE_OPTIONS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {pageCopy.animalTypes[option]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field
            id="manual-applicant-name"
            label={copy.fields.applicantName}
            error={issueText("applicantName")}
            required
          >
            <Input
              id="manual-applicant-name"
              value={caseForm.applicantName}
              onChange={(event) => updateCaseField("applicantName", event.target.value)}
              className="h-9"
              required
              {...invalidProps("applicantName")}
            />
          </Field>
          <Field
            id="manual-applicant-phone"
            label={copy.fields.applicantPhone}
            error={issueText("applicantPhone")}
            required
          >
            <Input
              id="manual-applicant-phone"
              value={caseForm.applicantPhone}
              onChange={(event) => updateCaseField("applicantPhone", event.target.value)}
              className="h-9"
              required
              {...invalidProps("applicantPhone")}
            />
          </Field>
          <Field id="manual-applicant-email" label={copy.fields.applicantEmail}>
            <Input
              id="manual-applicant-email"
              value={caseForm.applicantEmail ?? ""}
              onChange={(event) => updateCaseField("applicantEmail", event.target.value)}
              className="h-9"
              type="email"
            />
          </Field>
          <Field id="manual-housing-type" label={copy.fields.housingType}>
            <Input
              id="manual-housing-type"
              value={caseForm.housingType ?? ""}
              onChange={(event) => updateCaseField("housingType", event.target.value)}
              className="h-9"
            />
          </Field>
          <Field id="manual-family-size" label={copy.fields.familySize}>
            <Input
              id="manual-family-size"
              value={caseForm.familySize ?? ""}
              onChange={(event) => updateCaseField("familySize", event.target.value)}
              className="h-9"
              min={1}
              type="number"
            />
          </Field>
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          <Field id="manual-applicant-address" label={copy.fields.applicantAddress}>
            <Textarea
              id="manual-applicant-address"
              value={caseForm.applicantAddress ?? ""}
              onChange={(event) => updateCaseField("applicantAddress", event.target.value)}
              className="min-h-20"
            />
          </Field>
          <Field id="manual-existing-pets" label={copy.fields.existingPets}>
            <Textarea
              id="manual-existing-pets"
              value={caseForm.existingPets ?? ""}
              onChange={(event) => updateCaseField("existingPets", event.target.value)}
              className="min-h-20"
            />
          </Field>
          <Field id="manual-reason" label={copy.fields.reason}>
            <Textarea
              id="manual-reason"
              value={caseForm.reason ?? ""}
              onChange={(event) => updateCaseField("reason", event.target.value)}
              className="min-h-20"
            />
          </Field>
          <Field id="manual-preference-notes" label={copy.fields.preferenceNotes}>
            <Textarea
              id="manual-preference-notes"
              value={caseForm.preferenceNotes ?? ""}
              onChange={(event) => updateCaseField("preferenceNotes", event.target.value)}
              className="min-h-20"
            />
          </Field>
        </div>
      </FormSection>

      <FormSection title={copy.optionalTask} subtitle={copy.optionalTaskSubtitle}>
        <label className="flex h-9 items-center gap-2 rounded-md border border-[var(--color-border)] px-3 text-sm text-[var(--color-panel)]">
          <Checkbox
            checked={initialTask.enabled}
            onCheckedChange={(checked) => updateTaskField("enabled", checked === true)}
            aria-label={copy.createInitialTask}
          />
          {copy.createInitialTask}
        </label>

        {initialTask.enabled && (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <Field
              id="manual-task-status"
              label={copy.taskStatus}
              error={issueText("taskStatus")}
              required
            >
              <StatusSelect
                id="manual-task-status"
                statuses={followupStatuses}
                value={initialTask.statusId}
                onChange={(value) => updateTaskField("statusId", value)}
                placeholder={
                  followupStatusesQuery.isLoading ? pageCopy.common.loading : copy.chooseStatus
                }
                disabled={followupStatusesQuery.isLoading}
                invalid={issues.includes("taskStatus")}
              />
            </Field>
            <Field
              id="manual-task-title"
              label={copy.taskTitle}
              error={issueText("taskTitle")}
              required
            >
              <Input
                id="manual-task-title"
                value={initialTask.title}
                onChange={(event) => updateTaskField("title", event.target.value)}
                className="h-9"
                {...invalidProps("taskTitle")}
              />
            </Field>
            <Field id="manual-task-priority" label={copy.priority}>
              <Select
                value={initialTask.priority}
                onValueChange={(value) =>
                  updateTaskField("priority", value as CoordinatorTaskPriority)
                }
              >
                <SelectTrigger id="manual-task-priority" className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRIORITY_OPTIONS.map((option) => (
                    <SelectItem key={option} value={option}>
                      {pageCopy.priority[option]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field id="manual-task-due-at" label={copy.dueAt}>
              <Input
                id="manual-task-due-at"
                value={initialTask.dueAt ?? ""}
                onChange={(event) => updateTaskField("dueAt", event.target.value)}
                className="h-9"
                type="datetime-local"
              />
            </Field>
            <Field id="manual-task-assigned-to" label={copy.assignedTo}>
              <Input
                id="manual-task-assigned-to"
                value={initialTask.assignedTo ?? ""}
                onChange={(event) => updateTaskField("assignedTo", event.target.value)}
                className="h-9"
              />
            </Field>
            <Field id="manual-task-volunteer" label={copy.volunteer}>
              <Input
                id="manual-task-volunteer"
                value={initialTask.volunteer ?? ""}
                onChange={(event) => updateTaskField("volunteer", event.target.value)}
                className="h-9"
              />
            </Field>
            <Field id="manual-task-channel" label={copy.contactChannel}>
              <Select
                value={initialTask.contactChannel || "none"}
                onValueChange={(value) =>
                  updateTaskField(
                    "contactChannel",
                    value === "none" ? "" : (value as CoordinatorTaskContactChannel),
                  )
                }
              >
                <SelectTrigger id="manual-task-channel" className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{pageCopy.common.noChannel}</SelectItem>
                  {CONTACT_CHANNEL_OPTIONS.map((option) => (
                    <SelectItem key={option} value={option}>
                      {pageCopy.contactChannel[option]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field id="manual-task-type" label={copy.taskType}>
              <Input
                id="manual-task-type"
                value={initialTask.taskType ?? ""}
                onChange={(event) => updateTaskField("taskType", event.target.value)}
                className="h-9"
              />
            </Field>
            <div className="md:col-span-2 xl:col-span-4">
              <Field id="manual-task-remarks" label={copy.remarks}>
                <Textarea
                  id="manual-task-remarks"
                  value={initialTask.remarks ?? ""}
                  onChange={(event) => updateTaskField("remarks", event.target.value)}
                  className="min-h-20"
                />
              </Field>
            </div>
          </div>
        )}
      </FormSection>

      <FormSection title={copy.review}>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <ReviewItem label={copy.identity} value={identityReview} />
          <ReviewItem
            label={copy.caseStatus}
            value={statusLabel(selectedCaseStatus, language, copy.notSelected)}
          />
          <ReviewItem
            label={copy.applicant}
            value={caseForm.applicantName.trim() || copy.applicantMissing}
          />
          <ReviewItem
            label={copy.initialTask}
            value={
              initialTask.enabled
                ? statusLabel(selectedTaskStatus, language, copy.notSelected)
                : copy.noTask
            }
          />
        </div>
        {/* Beside the create button, where staff are looking when the attempt fails. */}
        <div ref={failureRef}>
          {issues.length > 0 && (
            <InlineAlert>{copy.validations.summary(issues.length)}</InlineAlert>
          )}
          {issues.length === 0 && serverFailure && <InlineAlert>{serverFailure}</InlineAlert>}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setAttempted(false);
              createCaseMutation.reset();
            }}
          >
            {copy.clearAlert}
          </Button>
          <Button type="submit" disabled={isSubmitting || caseStatuses.length === 0}>
            {isSubmitting ? copy.creating : copy.createCase}
          </Button>
        </div>
      </FormSection>
    </form>
  );
}
