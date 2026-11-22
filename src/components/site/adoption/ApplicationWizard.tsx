import { TaskPageHeader } from "../TaskPageHeader";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  PawPrint,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useForm, type FieldErrors, type FieldPath, type Resolver } from "react-hook-form";

import { useShortlist } from "../ShortlistContext";
import { getPublicAnimal } from "../../../lib/animals/publicAnimal.functions";
import {
  initialLinkedAdoptionSelection,
  loadJointPair,
  type AdoptionEntry,
  type JointCandidatePair,
} from "../../../lib/publicAdoption/applicationEntry";
import type { ShortlistItem } from "../../../lib/publicAdoption/shortlist";
import {
  jointAdoptionAnimalIds,
  jointAdoptionPartnerId,
} from "../../../lib/publicAdoption/jointAdoption";
import { TurnstileWidget, turnstileEnabled } from "../TurnstileWidget";
import {
  ADOPTION_DRAFT_STORAGE_KEY,
  pickAdoptionDraftData,
} from "../../../lib/publicAdoption/draft";
import {
  clearDraft,
  readDraft,
  writeDraft,
  type DraftReadResult,
} from "../../../lib/forms/localDraft";
import {
  ADOPTION_TERMS_VERSION,
  expandedAdoptionApplicationSchema,
  hongKongVisitDate,
  MAX_ADOPTION_PREFERENCES,
  type ExpandedAdoptionApplication,
} from "../../../lib/publicAdoption/schemas";
import {
  normalizeVisitWindows,
  type AdoptionSpecies,
} from "../../../lib/publicAdoption/visitWindows";
import { cn } from "../../../lib/utils";
import { GuidancePanel } from "./GuidancePanel";
import { PhotoUploader } from "./PhotoUploader";
import {
  createReusablePhotoUpload,
  type CompletedPhotoUpload,
  type SelectedPhoto,
} from "./photoUploaderLogic";
import {
  AnimalRankingFields,
  ContactFields,
  HomeFields,
  ReadinessFields,
  ReviewFields,
  VisitFields,
  type ApplicationFormValues,
  type RankedAnimalCard,
} from "./WizardFields";

const WIZARD_STEPS = [
  { id: "animals", zh: "動物排序", en: "Animal ranking" },
  { id: "contact", zh: "聯絡及家庭", en: "Contact and household" },
  { id: "home", zh: "家居環境", en: "Home environment" },
  { id: "readiness", zh: "照顧準備", en: "Care readiness" },
  { id: "visit", zh: "探望偏好", en: "Visit preferences" },
  { id: "photos", zh: "環境相片", en: "Photos" },
  { id: "review", zh: "檢查提交", en: "Review" },
] as const;

export function restoredAdoptionStep(step: number): number {
  const photoStep = WIZARD_STEPS.findIndex((item) => item.id === "photos");
  return Math.min(Math.max(step, 0), photoStep);
}

type WizardStepId = (typeof WIZARD_STEPS)[number]["id"];

const STEP_FIELDS: Record<WizardStepId, FieldPath<ApplicationFormValues>[]> = {
  animals: ["animalPreferences", "jointAdoption"],
  contact: [
    "language",
    "contact.applicantName",
    "contact.phone",
    "contact.email",
    "contact.address",
    "contact.preferredContactMethod",
    "contact.householdSize",
  ],
  home: [
    "home.housingType",
    "home.landlordRestrictions",
    "home.windowDoorSafety",
    "home.indoorSpaceNotes",
    "home.homeModificationsPossible",
  ],
  readiness: [
    "readiness.currentPets",
    "readiness.petCareExperience",
    "readiness.householdAgreement",
    "readiness.dailySchedule",
    "readiness.monthlyBudgetHkd",
    "readiness.emergencyCarePlan",
    "readiness.reason",
  ],
  visit: [
    "visit.dateRangeStart",
    "visit.dateRangeEnd",
    "visit.dogTimeWindows",
    "visit.catTimeWindows",
    "visit.notes",
  ],
  photos: [],
  review: ["terms.agreed"],
};

type SubmissionResult = {
  applicationId: string;
  reference: string;
  statusUrl: string;
};

async function submitAdoptionApplication(payload: unknown, photoUpload: CompletedPhotoUpload) {
  const payloadObject =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {};

  const response = await fetch("/api/adoption/applications", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      payload: payloadObject,
      applicationId: photoUpload.applicationId,
      photos: photoUpload.uploaded,
      statusToken: photoUpload.statusToken,
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (response.status === 409) {
    throw new Error("此申請已按原有資料提交。請先查看確認電郵中的狀態連結，再決定是否建立新申請。");
  }
  if (!response.ok) {
    throw new Error(typeof result.error === "string" ? result.error : "提交失敗，請稍後再試。");
  }
  return result as { applicationId: string; reference: string; statusUrl: string };
}

export function createDefaultValues(now = () => new Date()): ApplicationFormValues {
  const today = now();
  const datePlusDays = (days: number) =>
    hongKongVisitDate(new Date(today.getTime() + days * 86_400_000));
  return {
    language: "zh-HK",
    animalPreferences: [],
    contact: {
      applicantName: "",
      phone: "",
      email: "",
      address: "",
      preferredContactMethod: "whatsapp",
      householdSize: undefined,
    },
    home: {
      housingType: "私人樓宇",
      landlordRestrictions: "",
      windowDoorSafety: "",
      indoorSpaceNotes: "",
      homeModificationsPossible: null as unknown as boolean,
    },
    readiness: {
      currentPets: "",
      petCareExperience: "",
      householdAgreement: "" as "yes",
      dailySchedule: "",
      monthlyBudgetHkd: undefined,
      emergencyCarePlan: "",
      reason: "",
    },
    visit: {
      dateRangeStart: datePlusDays(3),
      dateRangeEnd: datePlusDays(17),
      dogTimeWindows: [],
      catTimeWindows: [],
      notes: "",
    },
    terms: {
      agreed: false,
      version: ADOPTION_TERMS_VERSION,
    },
    sourceMetadata: {
      source: "public_adoption_wizard",
      draftVersion: ADOPTION_DRAFT_STORAGE_KEY,
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function normalizeApplicationVisitValues(
  visit: ApplicationFormValues["visit"],
  species: readonly AdoptionSpecies[],
): ApplicationFormValues["visit"] {
  const windows = normalizeVisitWindows(species, {
    dog: visit.dogTimeWindows,
    cat: visit.catTimeWindows,
  });
  return { ...visit, dogTimeWindows: windows.dog, catTimeWindows: windows.cat };
}
export function draftHasRetiredAnswers(draft: Record<string, unknown>) {
  const contact = isRecord(draft.contact) ? draft.contact : {};
  const readiness = isRecord(draft.readiness) ? draft.readiness : {};
  const visit = isRecord(draft.visit) ? draft.visit : {};
  return (
    contact.preferredContactMethod === "email" ||
    (typeof readiness.householdAgreement === "string" &&
      readiness.householdAgreement !== "" &&
      readiness.householdAgreement !== "yes" &&
      readiness.householdAgreement !== "no") ||
    (Array.isArray(visit.catTimeWindows) &&
      visit.catTimeWindows.some(
        (value) => value === "weekday_morning" || value === "weekend_morning",
      ))
  );
}

export function mergeDraftValues(
  defaultValues: ApplicationFormValues,
  draft: Record<string, unknown>,
  species: readonly AdoptionSpecies[],
) {
  const contact = isRecord(draft.contact) ? { ...draft.contact } : {};
  if (contact.preferredContactMethod === "email") contact.preferredContactMethod = "";
  const home = isRecord(draft.home) ? draft.home : {};
  const readiness = isRecord(draft.readiness) ? { ...draft.readiness } : {};
  if (readiness.householdAgreement !== "yes" && readiness.householdAgreement !== "no")
    readiness.householdAgreement = "";
  const visit = isRecord(draft.visit) ? draft.visit : {};
  const terms = isRecord(draft.terms) ? draft.terms : {};
  const sourceMetadata = isRecord(draft.sourceMetadata) ? draft.sourceMetadata : {};

  const mergedVisit = {
    ...defaultValues.visit,
    ...visit,
    dogTimeWindows: Array.isArray(visit.dogTimeWindows)
      ? visit.dogTimeWindows
      : defaultValues.visit.dogTimeWindows,
    catTimeWindows: Array.isArray(visit.catTimeWindows)
      ? visit.catTimeWindows
      : defaultValues.visit.catTimeWindows,
  } as ApplicationFormValues["visit"];

  return {
    ...defaultValues,
    language: draft.language === "en" || draft.language === "zh-HK" ? draft.language : "zh-HK",
    contact: { ...defaultValues.contact, ...contact },
    home: { ...defaultValues.home, ...home },
    readiness: { ...defaultValues.readiness, ...readiness },
    visit: normalizeApplicationVisitValues(mergedVisit, species),
    terms: {
      agreed: terms.version === ADOPTION_TERMS_VERSION && terms.agreed === true,
      version: ADOPTION_TERMS_VERSION,
    },
    animalPreferences: [],
    sourceMetadata: { ...defaultValues.sourceMetadata, ...sourceMetadata },
  } as ApplicationFormValues;
}

function getErrorAtPath(errors: FieldErrors<ApplicationFormValues>, path: string) {
  return path.split(".").reduce<unknown>((current, key) => {
    if (!isRecord(current)) return undefined;
    return current[key];
  }, errors);
}

function hasExpectedSubmissionResult(result: SubmissionResult) {
  return Boolean(result.applicationId && result.reference && result.statusUrl);
}

function AdoptionEntryPanel({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="container-wide py-10" style={{ minHeight: "85vh" }}>
      <section className="mx-auto max-w-2xl rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-center shadow-soft">
        <PawPrint className="mx-auto h-12 w-12 text-[var(--color-primary)]" aria-hidden="true" />
        <h1 className="mt-4 text-2xl font-bold text-[var(--color-panel)]">{title}</h1>
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">{description}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">{children}</div>
      </section>
    </main>
  );
}

function AdoptionBrowseLinks({ species }: { species?: AdoptionSpecies }) {
  const dogFirst = species === "dog";
  return (
    <>
      <Link to={dogFirst ? "/animals/dog" : "/animals/cat"} className="btn-primary min-h-11">
        {dogFirst ? "瀏覽可領養狗隻" : "瀏覽可領養貓隻"}
      </Link>
      <Link to={dogFirst ? "/animals/cat" : "/animals/dog"} className="btn-secondary min-h-11">
        {dogFirst ? "瀏覽可領養貓隻" : "瀏覽可領養狗隻"}
      </Link>
    </>
  );
}

export function ApplicationWizard({ entry = { kind: "shortlist" } }: { entry?: AdoptionEntry }) {
  const {
    items,
    clearIntent,
    removeItem,
    reorderAdoptions,
    ready: shortlistReady,
  } = useShortlist();
  const [selection, setSelection] = useState<"linked" | "shortlist" | null>(null);
  const [namedShortlist, setNamedShortlist] = useState<
    (ShortlistItem & { animalType: AdoptionSpecies })[] | null
  >(null);
  const [linkedRemoved, setLinkedRemoved] = useState(false);
  const [jointChoice, setJointChoice] = useState<"pair" | "other" | null>(null);
  const candidate = entry.kind === "linked" ? entry.candidate : null;
  const [isCheckingPair, setIsCheckingPair] = useState(false);
  const [latestJointPair, setLatestJointPair] = useState<JointCandidatePair | null>();
  const jointPair =
    latestJointPair === undefined
      ? "jointPair" in entry
        ? entry.jointPair
        : undefined
      : latestJointPair;
  const defaultValues = useMemo(() => createDefaultValues(), []);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(currentStepIndex);
  useEffect(() => {
    if (previousStep.current !== currentStepIndex) stepHeading.current?.focus();
    previousStep.current = currentStepIndex;
  }, [currentStepIndex]);
  const [photos, setPhotos] = useState<SelectedPhoto[]>([]);
  const uploadSession = useMemo(() => createReusablePhotoUpload(), []);
  const [serverError, setServerError] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [submission, setSubmission] = useState<SubmissionResult | null>(null);
  const [storageReady, setStorageReady] = useState(false);
  const readyForEntry = storageReady && shortlistReady !== false;
  const [saveOnDevice, setSaveOnDevice] = useState(false);
  const [draftOffer, setDraftOffer] = useState<DraftReadResult<Record<string, unknown>> | null>(
    null,
  );
  const [draftNeedsUpdate, setDraftNeedsUpdate] = useState(false);
  const [draftStatus, setDraftStatus] = useState<"idle" | "restored" | "saved" | "unavailable">(
    "idle",
  );

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    getValues,
    reset,
    setValue,
    trigger,
    watch,
  } = useForm<ApplicationFormValues>({
    defaultValues,
    resolver: zodResolver(expandedAdoptionApplicationSchema) as Resolver<ApplicationFormValues>,
    mode: "onTouched",
  });

  const currentStep = WIZARD_STEPS[currentStepIndex] ?? WIZARD_STEPS[0];
  const progress = ((currentStepIndex + 1) / WIZARD_STEPS.length) * 100;
  const watchedValues = watch();
  const language = watch("language");

  const adoptionItems = useMemo(
    () =>
      items
        .filter(
          (item): item is typeof item & { animalType: "cat" | "dog" } =>
            item.intent === "adoption" && (item.animalType === "cat" || item.animalType === "dog"),
        )
        .sort((left, right) => left.rank - right.rank)
        .slice(0, MAX_ADOPTION_PREFERENCES),
    [items],
  );

  const selectionMode =
    selection ??
    (candidate ? initialLinkedAdoptionSelection(candidate, adoptionItems) : "shortlist");
  useEffect(() => {
    if (!readyForEntry || !candidate || selection !== null || selectionMode === "choice") return;
    // Another tab may edit the saved shortlist while this application is open.
    if (selectionMode === "shortlist") setNamedShortlist(adoptionItems);
    setSelection(selectionMode);
  }, [adoptionItems, candidate, readyForEntry, selection, selectionMode]);

  const selected = useMemo(
    () =>
      selectionMode === "linked"
        ? candidate && !linkedRemoved
          ? [candidate]
          : []
        : (namedShortlist ?? adoptionItems),
    [adoptionItems, candidate, linkedRemoved, namedShortlist, selectionMode],
  );
  const hasPairMember = selected.some((item) => jointAdoptionPartnerId(item.id));
  const jointPending = jointChoice === null && hasPairMember;
  const jointConfirmed = jointChoice === "pair" && Boolean(jointPair);
  const otherChoices = selected.some((item) => !jointAdoptionPartnerId(item.id));
  const rankedAnimals = useMemo<RankedAnimalCard[]>(() => {
    const choices =
      jointConfirmed && jointPair
        ? jointPair
        : selected.filter((item) => !jointAdoptionPartnerId(item.id));
    return choices.map((item, index) => {
      const animal = !jointConfirmed && candidate?.id === item.id ? candidate : item;
      return {
        animalId: animal.id,
        animalName: animal.name,
        animalType: animal.animalType,
        imageUrl: animal.imageUrl,
        rank: index + 1,
      };
    });
  }, [candidate, jointConfirmed, jointPair, selected]);

  const rankedPreferences = useMemo(
    () =>
      rankedAnimals.map((animal) => ({
        rank: animal.rank,
        animalId: animal.animalId,
        animalName: animal.animalName,
        animalType: animal.animalType,
      })),
    [rankedAnimals],
  );

  const saveDraft = useCallback(() => {
    if (!storageReady || !saveOnDevice || submission) return;
    try {
      const saved = writeDraft(
        window.localStorage,
        ADOPTION_DRAFT_STORAGE_KEY,
        pickAdoptionDraftData(getValues()),
        currentStepIndex,
      );
      setDraftStatus(saved ? "saved" : "unavailable");
    } catch {
      setDraftStatus("unavailable");
    }
  }, [currentStepIndex, getValues, saveOnDevice, storageReady, submission]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const found = readDraft<Record<string, unknown>>(
          window.localStorage,
          ADOPTION_DRAFT_STORAGE_KEY,
        );
        setDraftOffer(found.state === "none" ? null : found);
        if (found.state === "expired") setDraftStatus("idle");
      } catch {
        setDraftStatus("unavailable");
        setDraftOffer({ state: "invalid" });
      } finally {
        setStorageReady(true);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function confirmJointAdoption() {
    setIsCheckingPair(true);
    const pair = await loadJointPair((input) => getPublicAnimal({ data: input })).catch(
      () => undefined,
    );
    setLatestJointPair(pair ?? null);
    setIsCheckingPair(false);
    if (pair) setJointChoice("pair");
  }

  function clearSavedDraft() {
    try {
      clearDraft(window.localStorage, ADOPTION_DRAFT_STORAGE_KEY);
    } catch {
      /* Storage unavailable. */
    }
    setDraftOffer(null);
    setSaveOnDevice(false);
    setDraftStatus("idle");
  }

  // A saved draft can outlive its visit dates or predate the phone validation.
  // Check previously completed questions before resuming or opening the review.
  function goToCheckedStep(destination: number, values: ApplicationFormValues) {
    const result = expandedAdoptionApplicationSchema.safeParse(values);
    if (!result.success) {
      const invalidFields = new Set(result.error.issues.map((issue) => issue.path.join(".")));
      const firstInvalid = WIZARD_STEPS.findIndex(
        (step, index) =>
          index > 0 &&
          index < destination &&
          STEP_FIELDS[step.id].some((name) => invalidFields.has(name)),
      );
      if (firstInvalid >= 0) {
        setCurrentStepIndex(firstInvalid);
        void trigger(STEP_FIELDS[WIZARD_STEPS[firstInvalid]!.id]);
        return;
      }
    }
    setCurrentStepIndex(destination);
  }

  function restoreSavedDraft() {
    if (draftOffer?.state !== "available") return;
    const safe = pickAdoptionDraftData(draftOffer.draft.data);
    setDraftNeedsUpdate(draftHasRetiredAnswers(safe));
    const restored = mergeDraftValues(
      defaultValues,
      safe,
      rankedPreferences.map((animal) => animal.animalType),
    );
    reset(restored);
    goToCheckedStep(
      jointPending || jointConfirmed ? 0 : restoredAdoptionStep(draftOffer.draft.step),
      restored,
    );
    setDraftOffer(null);
    setSaveOnDevice(true);
    setDraftStatus("restored");
  }

  useEffect(() => {
    if (!storageReady) return;
    const species = rankedPreferences.map((animal) => animal.animalType);
    const windows = normalizeVisitWindows(species, {
      dog: getValues("visit.dogTimeWindows"),
      cat: getValues("visit.catTimeWindows"),
    });

    setValue(
      "jointAdoption",
      jointConfirmed ? { animalIds: [...jointAdoptionAnimalIds] } : undefined,
    );
    setValue("animalPreferences", rankedPreferences, {
      shouldDirty: true,
      shouldValidate: currentStep.id === "animals",
    });
    setValue("visit.dogTimeWindows", windows.dog, {
      shouldDirty: true,
      shouldValidate: currentStep.id === "visit",
    });
    setValue("visit.catTimeWindows", windows.cat, {
      shouldDirty: true,
      shouldValidate: currentStep.id === "visit",
    });
  }, [currentStep.id, getValues, jointConfirmed, rankedPreferences, setValue, storageReady]);

  useEffect(() => {
    if (!storageReady || !saveOnDevice || submission || draftOffer) return;
    let timer: number | undefined;
    const schedule = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(saveDraft, 500);
    };
    const subscription = watch(schedule);
    schedule();
    return () => {
      subscription.unsubscribe();
      if (timer) window.clearTimeout(timer);
    };
  }, [draftOffer, saveDraft, saveOnDevice, storageReady, submission, watch]);

  useEffect(() => {
    if (jointPending || rankedAnimals.length === 0) setCurrentStepIndex(0);
  }, [jointPending, rankedAnimals.length]);

  function moveAnimal(animalId: string, direction: "up" | "down") {
    const animalIds = rankedAnimals.map((animal) => animal.animalId);
    const currentIndex = animalIds.indexOf(animalId);
    const nextIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;
    if (currentIndex < 0 || nextIndex < 0 || nextIndex >= animalIds.length) return;

    const nextAnimalIds = [...animalIds];
    [nextAnimalIds[currentIndex], nextAnimalIds[nextIndex]] = [
      nextAnimalIds[nextIndex],
      nextAnimalIds[currentIndex],
    ];
    if (namedShortlist) {
      setNamedShortlist(
        [...namedShortlist].sort(
          (left, right) => nextAnimalIds.indexOf(left.id) - nextAnimalIds.indexOf(right.id),
        ),
      );
    }
    reorderAdoptions(nextAnimalIds);

    const nextPreferences = nextAnimalIds
      .map((id, index) => {
        const animal = rankedAnimals.find((item) => item.animalId === id);
        if (!animal) return null;
        return {
          rank: index + 1,
          animalId: animal.animalId,
          animalName: animal.animalName,
          animalType: animal.animalType,
        };
      })
      .filter((animal): animal is (typeof rankedPreferences)[number] => Boolean(animal));

    setValue("animalPreferences", nextPreferences, { shouldDirty: true, shouldValidate: true });
  }

  function removeAnimal(animalId: string) {
    if (selectionMode === "linked") {
      setLinkedRemoved(true);
    } else if (namedShortlist) {
      setNamedShortlist(namedShortlist.filter((animal) => animal.id !== animalId));
      clearIntent("adoption", [animalId]);
    } else {
      removeItem(animalId);
    }
  }

  async function goToNextStep() {
    setServerError(null);
    if (jointPending) return;
    if (currentStep.id === "photos" && photos.length === 0) {
      setServerError("請上載至少一張家居或窗門相片。");
      return;
    }
    const fields = STEP_FIELDS[currentStep.id];
    const valid = fields.length === 0 ? true : await trigger(fields, { shouldFocus: true });
    if (!valid) return;
    const nextIndex = Math.min(currentStepIndex + 1, WIZARD_STEPS.length - 1);
    if (currentStep.id === "photos") goToCheckedStep(nextIndex, getValues());
    else setCurrentStepIndex(nextIndex);
  }

  function goToPreviousStep() {
    setServerError(null);
    setCurrentStepIndex((index) => Math.max(index - 1, 0));
  }

  function focusFirstInvalidStep(invalidErrors: FieldErrors<ApplicationFormValues>) {
    const invalidStepIndex = WIZARD_STEPS.findIndex((step) =>
      STEP_FIELDS[step.id].some((path) => Boolean(getErrorAtPath(invalidErrors, path))),
    );
    if (invalidStepIndex >= 0) setCurrentStepIndex(invalidStepIndex);
    setServerError("請檢查紅色提示，再提交申請。");
  }

  async function onSubmit(values: ApplicationFormValues) {
    setServerError(null);
    if (jointPending) {
      setCurrentStepIndex(0);
      return;
    }
    if (photos.length === 0) {
      setCurrentStepIndex(WIZARD_STEPS.findIndex((step) => step.id === "photos"));
      setServerError("請上載至少一張家居或窗門相片。");
      return;
    }
    if (turnstileEnabled && !turnstileToken && !uploadSession.has(photos)) {
      setServerError("請先完成人機驗證。");
      return;
    }

    let result: SubmissionResult;
    try {
      const payload: ExpandedAdoptionApplication = expandedAdoptionApplicationSchema.parse(values);
      const uploaded = await uploadSession.upload(photos, turnstileToken);
      setTurnstileToken(null);
      result = await submitAdoptionApplication(payload, uploaded);
      if (!hasExpectedSubmissionResult(result)) {
        throw new Error("提交回覆不完整，請稍後再試。");
      }
    } catch (error) {
      if (turnstileEnabled && !uploadSession.has(photos)) {
        setTurnstileToken(null);
        setTurnstileResetKey((key) => key + 1);
      }
      setServerError(error instanceof Error ? error.message : "提交失敗，請稍後再試。");
      return;
    }

    try {
      clearDraft(window.localStorage, ADOPTION_DRAFT_STORAGE_KEY);
      setSaveOnDevice(false);
      setDraftStatus("idle");
    } catch {
      setDraftStatus("unavailable");
    }
    if (selectionMode !== "linked") {
      clearIntent(
        "adoption",
        values.animalPreferences.map((animal) => animal.animalId),
      );
    }
    setSubmission(result);
  }

  function renderStep() {
    switch (currentStep.id) {
      case "animals":
        if (jointConfirmed) {
          return (
            <section className="space-y-3">
              <p className="font-semibold">
                {rankedAnimals.map((animal) => animal.animalName).join("、")}
              </p>
              <p>兩隻貓貓會一併申請領養。</p>
              <button type="button" className="btn-secondary" onClick={() => setJointChoice(null)}>
                更改選擇
              </button>
            </section>
          );
        }
        return (
          <AnimalRankingFields
            animals={rankedAnimals}
            onMove={moveAnimal}
            onRemove={removeAnimal}
          />
        );
      case "contact":
        return <ContactFields register={register} errors={errors} />;
      case "home":
        return <HomeFields register={register} errors={errors} setValue={setValue} watch={watch} />;
      case "readiness":
        return <ReadinessFields register={register} errors={errors} />;
      case "visit":
        return (
          <VisitFields register={register} errors={errors} setValue={setValue} watch={watch} />
        );
      case "photos":
        return (
          <PhotoUploader
            photos={photos}
            onPhotosChange={(nextPhotos) => {
              setPhotos(nextPhotos);
              setTurnstileToken(null);
              if (turnstileEnabled) setTurnstileResetKey((key) => key + 1);
            }}
          />
        );
      case "review":
        return (
          <ReviewFields
            values={watchedValues}
            photos={photos}
            register={register}
            errors={errors}
            turnstileSlot={
              <TurnstileWidget
                resetKey={turnstileResetKey}
                onVerify={setTurnstileToken}
                onExpire={() => setTurnstileToken(null)}
                language={language === "en" ? "en" : "zh-tw"}
                className="min-h-16"
              />
            }
          />
        );
    }
  }

  if (submission) {
    return (
      <main className="container-wide py-10">
        <section className="mx-auto max-w-2xl rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-center shadow-soft">
          <CheckCircle2 className="mx-auto h-14 w-14 text-[var(--color-success)]" />
          <h1 className="mt-4 text-2xl font-bold text-[var(--color-panel)]">申請已提交</h1>
          <p className="mt-2 text-sm text-[var(--color-text-muted)]">
            參考編號：
            <span className="font-semibold text-[var(--color-panel)]">{submission.reference}</span>
          </p>
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <a href={submission.statusUrl} className="btn-primary min-h-11">
              <ClipboardCheck className="h-4 w-4" />
              查看申請狀態
            </a>
            <Link to="/animals/cat" className="btn-outline">
              <PawPrint className="h-4 w-4" />
              返回動物列表
            </Link>
          </div>
        </section>
      </main>
    );
  }

  if (entry.kind === "unavailable" || entry.kind === "error") {
    return (
      <AdoptionEntryPanel
        title={entry.kind === "error" ? "暫時未能載入動物資料" : "此連結的動物目前未能申請領養"}
        description={
          entry.kind === "error"
            ? "請稍後再試，或查看其他待領養動物。"
            : "連結可能已失效，請查看目前可申請領養的動物。"
        }
      >
        {entry.kind === "error" ? (
          <button
            type="button"
            className="btn-primary min-h-11"
            onClick={() => window.location.reload()}
          >
            重新載入
          </button>
        ) : null}
        <AdoptionBrowseLinks species={entry.species} />
      </AdoptionEntryPanel>
    );
  }

  if (!readyForEntry) {
    return (
      <main className="container-wide py-10" style={{ minHeight: "85vh" }}>
        <section className="mx-auto max-w-2xl rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-center shadow-soft">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-[var(--color-primary)]" />
          <h1 className="mt-4 text-2xl font-bold text-[var(--color-panel)]">領養申請</h1>
          <p className="mt-3 text-sm text-[var(--color-text-muted)]">正在準備申請表...</p>
        </section>
      </main>
    );
  }

  if (selectionMode === "choice" && candidate) {
    return (
      <AdoptionEntryPanel
        title="請選擇今次申請的動物"
        description={`此連結是為${candidate.name}而設。你在此裝置的領養清單首選是${adoptionItems[0].name}。`}
      >
        <button
          type="button"
          className="btn-primary min-h-11"
          onClick={() => setSelection("linked")}
        >
          {jointAdoptionPartnerId(candidate.id)
            ? `查看${candidate.name}的一對領養要求`
            : `只申請領養${candidate.name}`}
        </button>
        <Link to="/adoption/apply" className="btn-secondary min-h-11">
          使用現有領養清單
        </Link>
      </AdoptionEntryPanel>
    );
  }

  if (jointPending || (jointChoice === "pair" && !jointPair)) {
    return (
      <AdoptionEntryPanel
        title="一對領養"
        description={
          jointPair
            ? `${jointPair.map((animal) => animal.name).join("和")}須一同領養。確認後，今次申請只會包括這對貓貓。`
            : "這對貓貓目前未能一起申請領養。你可以稍後再試，或瀏覽其他待領養動物。"
        }
      >
        {jointPair && (
          <>
            <button
              type="button"
              className="btn-primary min-h-11"
              onClick={confirmJointAdoption}
              disabled={isCheckingPair}
            >
              {isCheckingPair ? "正在確認領養資料…" : "確認一對領養"}
            </button>
            {jointPair.map((animal) => (
              <Link
                key={animal.id}
                to="/animals/cat/$id"
                params={{ id: animal.id }}
                className="btn-secondary min-h-11"
              >
                查看{animal.name}的資料
              </Link>
            ))}
          </>
        )}
        {otherChoices && (
          <button
            type="button"
            className="btn-secondary min-h-11"
            onClick={() => setJointChoice("other")}
            disabled={isCheckingPair}
          >
            申請其他已選動物
          </button>
        )}
        {selectionMode === "linked" && adoptionItems.length > 0 && (
          <Link to="/adoption/apply" className="btn-secondary min-h-11">
            使用現有領養清單
          </Link>
        )}
        <AdoptionBrowseLinks species="cat" />
      </AdoptionEntryPanel>
    );
  }

  if (rankedAnimals.length === 0) {
    return (
      <AdoptionEntryPanel
        title="請先選擇想領養的動物"
        description="將想領養的動物加入清單後，便可開始申請。最多可選三隻。"
      >
        <AdoptionBrowseLinks species={candidate?.animalType} />
        {candidate && adoptionItems.length > 0 ? (
          <Link to="/adoption/apply" className="btn-secondary min-h-11">
            使用現有領養清單
          </Link>
        ) : null}
      </AdoptionEntryPanel>
    );
  }

  return (
    <main className="bg-[var(--color-bg)] py-8">
      <div className="container-wide">
        <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <TaskPageHeader kicker="正式領養申請 · 七個步驟" title="領養申請">
            <p>
              開始前請準備聯絡及住屋資料、照顧安排、可探望日期，以及家居安全相片；相片請勿包含證件或門牌。
            </p>
            <p>草稿只會在你選擇後儲存於此裝置，7 日後自動清除；相片、同意及驗證資料不會保存。</p>
          </TaskPageHeader>
          <p className="text-xs text-[var(--color-text-muted)]" role="status">
            {draftStatus === "restored"
              ? "已載入本機草稿"
              : draftStatus === "saved"
                ? "草稿已儲存"
                : draftStatus === "unavailable"
                  ? "本機草稿暫時不可用"
                  : saveOnDevice
                    ? "此裝置會保存草稿"
                    : "草稿保存預設關閉"}
          </p>
        </div>

        <section className="mb-4 space-y-3 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-sm">
          {draftOffer && (
            <div role="status" className="space-y-2">
              <p>
                {draftOffer.state === "available"
                  ? "此裝置有未完成草稿。恢復後相片須重新選擇，條款須重新確認。"
                  : "舊草稿已過期、格式不符或本機儲存不可用；不會自動載入。"}
              </p>
              {draftOffer.state === "available" && (
                <button type="button" className="btn-secondary" onClick={restoreSavedDraft}>
                  恢復草稿並在此裝置繼續儲存
                </button>
              )}
              <button type="button" className="underline" onClick={clearSavedDraft}>
                清除草稿並重新開始
              </button>
            </div>
          )}
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              aria-label="在此裝置保存領養草稿"
              checked={saveOnDevice}
              disabled={Boolean(draftOffer)}
              onChange={(event) => {
                if (event.target.checked) setSaveOnDevice(true);
                else clearSavedDraft();
              }}
            />
            <span>在此裝置保存草稿（7 日後自動清除）</span>
          </label>
        </section>

        {draftNeedsUpdate ? (
          <p
            role="alert"
            className="mb-4 rounded-md border border-[var(--color-border)] bg-[var(--color-primary-highlight)] p-3 text-sm text-[var(--color-panel)]"
          >
            草稿中的部分舊選項已移除。請重新選擇聯絡方法、家庭成員同意與貓舍參觀時間。 / Some saved
            choices have changed. Please review contact method, household agreement, and cat visit
            times.
          </p>
        ) : null}
        <form
          onSubmit={handleSubmit(onSubmit, focusFirstInvalidStep)}
          className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]"
        >
          <input type="hidden" {...register("terms.version")} />

          <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] shadow-soft">
            <div className="border-b border-[var(--color-divider)] p-4">
              <div className="mb-3 h-2 overflow-hidden rounded-full bg-[var(--color-surface-offset)]">
                <div
                  className="h-full rounded-full bg-[var(--color-primary)] transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
              {/* On a phone the seven labels stacked into a full screen before the
                  form began; there the row shows numbers only (the progress bar
                  and the step heading below name the current step) and the
                  labels stay available to screen readers. */}
              <ol className="grid grid-cols-7 gap-1.5 sm:grid-cols-2 sm:gap-2 xl:grid-cols-7">
                {WIZARD_STEPS.map((step, index) => {
                  const complete = index < currentStepIndex;
                  const active = index === currentStepIndex;
                  return (
                    <li
                      key={step.id}
                      aria-current={active ? "step" : undefined}
                      className={cn(
                        "rounded-md border px-1 py-1.5 text-center text-xs sm:px-3 sm:py-2 sm:text-left",
                        active
                          ? "border-[var(--color-primary)] bg-[var(--color-primary-highlight)] text-[var(--color-panel)]"
                          : complete
                            ? "border-[var(--color-border)] bg-[var(--color-surface-offset)] text-[var(--color-panel)]"
                            : "border-[var(--color-border)] text-[var(--color-text-muted)]",
                      )}
                    >
                      <span className="block font-semibold">
                        {index + 1}
                        <span className="sr-only sm:not-sr-only">
                          . {jointConfirmed && step.id === "animals" ? "一對領養" : step.zh}
                        </span>
                      </span>
                      <span className="sr-only sm:not-sr-only">
                        {jointConfirmed && step.id === "animals" ? "Joint adoption" : step.en}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>

            <div className="p-4 sm:p-6">
              <div className="mb-5">
                <p className="text-sm font-semibold text-[var(--color-primary)]">
                  Step {currentStepIndex + 1} of {WIZARD_STEPS.length}
                </p>
                <h2
                  ref={stepHeading}
                  tabIndex={-1}
                  className="mt-1 scroll-mt-28 text-2xl font-bold text-[var(--color-panel)]"
                >
                  {jointConfirmed && currentStep.id === "animals" ? "一對領養" : currentStep.zh}
                </h2>
                <p className="text-sm text-[var(--color-text-muted)]">
                  {jointConfirmed && currentStep.id === "animals"
                    ? "Joint adoption"
                    : currentStep.en}
                </p>
              </div>

              {renderStep()}

              {serverError ? (
                <p
                  className="mt-4 rounded-md bg-[var(--color-primary-highlight)] px-3 py-2 text-sm text-[var(--color-error)]"
                  role="alert"
                >
                  {serverError}
                </p>
              ) : null}

              <div className="mt-6 flex flex-col-reverse gap-3 border-t border-[var(--color-divider)] pt-4 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={goToPreviousStep}
                  disabled={currentStepIndex === 0 || isSubmitting}
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-[var(--color-border)] px-4 py-2 text-sm font-semibold text-[var(--color-panel)] hover:bg-[var(--color-surface-offset)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowLeft className="h-4 w-4" />
                  上一步
                </button>

                {currentStep.id === "review" ? (
                  <button
                    type="submit"
                    disabled={
                      isSubmitting ||
                      (turnstileEnabled && !turnstileToken && !uploadSession.has(photos))
                    }
                    className="btn-primary min-h-11"
                  >
                    {isSubmitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    {isSubmitting ? "提交中" : "提交申請"}
                  </button>
                ) : (
                  <button type="button" onClick={goToNextStep} className="btn-primary min-h-11">
                    下一步
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </section>

          <GuidancePanel stepId={currentStep.id} jointAdoption={jointConfirmed} />
        </form>
      </div>
    </main>
  );
}
