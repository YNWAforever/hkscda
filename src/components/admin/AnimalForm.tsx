import { animalDisplayReference } from "../../lib/animals/adminSearch";
import { animalListCopy } from "./animalListCopy";
import { ConfirmActionDialog } from "./ConfirmActionDialog";
import { FocusCompletion } from "./FocusCompletion";
import { RecordMoreActions } from "./RecordMoreActions";
import {
  advanceRecordListSelection,
  readRecordListReturn,
  recordLinkFromList,
  recordListHref,
} from "../../lib/admin/recordListContext";
import {
  chooseDraftValue,
  mergeAnimalDraft,
  sameDraftValue,
  type DraftBody,
  type FieldConflict,
} from "./animalDraftMerge";
import { AnimalPhotoPreview } from "./AnimalPhotoPreview";
import { AnimalPhotoFramingPanel } from "./AnimalPhotoFramingPanel";
import { clampAnimalFocal } from "./animalPhotoCrop";
import {
  ANIMAL_GALLERY_LIMIT,
  ANIMAL_IMAGE_MIME_TYPES,
  animalPhotoFileIssue,
} from "../../lib/animals/photoUpload";
import { Button } from "@/components/ui/button";
import { PublishBar, type PublishRequest } from "./content/PublishBar";
import { ContentReviewPanel } from "./content/ContentReview";
import { reviewCopy } from "./content/reviewCopy";
import { animalEditorListHref, type AnimalEditorSearch } from "../../lib/animals/adminListState";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useNavigate } from "@tanstack/react-router";
import { ImagePlus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchAdminJson } from "../../lib/admin/http";
import { AdminApiError } from "../../lib/admin/session";
import {
  buildPublicProfile,
  isPublicProfileField,
  publicProfileLabel,
  toPublicProfileFields,
  type PublicProfileFields,
  type PublicProfileIssue,
} from "../../lib/animals/publicProfileInput";
import {
  derivedPublicAge,
  estimatedAgeUnits,
  publicAgePresentation,
  simpleEstimatedAge,
} from "../../lib/animals/publicAge";
import { publicDraftPresentation } from "../../lib/animals/publicProfilePresentation";
import { publicProfileErrorMessages, publicProfileFieldId } from "./animalProfileValidation";
import { animalProfileCopy } from "./animalProfileCopy";
import type { Animal } from "../../types/animal";
import { AnimalGalleryEditor, type EditableGalleryItem } from "./AnimalGalleryEditor";
import { ageEstimateConflictsWithBirthday } from "./animalAgeEstimate";
import { animalPhotoInputClass } from "./animalPhotoInput";
import { hasPublishablePhoto } from "./animalPublishWarnings";
import { useAdminLanguage } from "./adminI18n";
import { animalFormCopy } from "./animalFormCopy";
import { isPubliclyVisibleStatus } from "../../types/animal";
import { saveAnimalDraft } from "./animalDraftSaveRecovery";
import { uploadAnimalPhotoOnce, type UploadedAnimalPhotos } from "./animalPhotoUpload";
import { useAdminCopy } from "./i18n/copy";
import { useLeaveConfirm } from "./useLeaveConfirm";
import { localizedText } from "./i18n/localizedText";

function buildAnimalSchema(messages: { name: string; type: string; gender: string }) {
  return z.object({
    name: z.string().trim().min(1, messages.name),
    name_en: z.string().optional(),
    type: z.enum(["cat", "dog", "sponsor"], { error: messages.type }),
    gender: z.enum(["male", "female"], { error: messages.gender }),
    // The age is optional here because it can come from the public profile's date of birth.
    // Whether one of the two sources is present is checked on save, where both values are
    // visible: the birthday is stored in the public-profile state, not in this schema.
    age: z.string().trim().optional(),
    age_en: z.string().optional(),
    notes: z.string().optional(),
    notes_en: z.string().optional(),
    description: z.string().optional(),
    description_en: z.string().optional(),
    status: z.enum(["available", "adopted", "fostered"]),
    // Publication is independent of the care state above. Before this existed
    // the only way to take a record off the public site was to claim the animal
    // had been adopted or fostered -- falsifying its care record to achieve an
    // editorial outcome.
    publication_state: z.enum(["draft", "published", "unpublished"]),
    // Adoption and sponsorship are independent memberships, and both can be
    // true. They drive the public RLS policy and both public catalogues, but
    // until now the editor could not read or write either -- the only way to
    // change a catalogue was to change the species, which the
    // animal_catalog_membership_defaults trigger then used to rewrite BOTH
    // flags. Exposing them directly is what makes that indirection unnecessary.
    adoption_eligible: z.boolean(),
    sponsorship_eligible: z.boolean(),
  });
}

type FormValues = z.infer<ReturnType<typeof buildAnimalSchema>>;

interface AnimalFormProps {
  existing?: Animal;
  returnSearch?: AnimalEditorSearch;
  requestedPanel?: string;
  recordListActorId?: string | null;
}

type PublishedVersion = { id: string; revision: number };
type SavedReview = { classification: "approved" | "demo" | "needs_review"; evidence: string };
interface AnimalEditorRead {
  animal?: Animal | null;
  draft: { revision: number; body: DraftBody } | null;
  versions: PublishedVersion[];
  review?: SavedReview | null;
  draft_photo_urls?: Record<string, string>;
}

function readAnimalEditor(id: string) {
  return fetchAdminJson<AnimalEditorRead>("/api/admin/animals/publication/", {
    method: "POST",
    body: JSON.stringify({ kind: "read", animal_id: id }),
  });
}

function editorValues(body: DraftBody): FormValues {
  return {
    name: String(body.name ?? ""),
    name_en: String(body.name_en ?? ""),
    type: (body.type || "") as FormValues["type"],
    gender: (body.gender || "") as FormValues["gender"],
    age: String(body.age ?? ""),
    age_en: String(body.age_en ?? ""),
    notes: String(body.notes ?? ""),
    notes_en: String(body.notes_en ?? ""),
    description: String(body.description ?? ""),
    description_en: String(body.description_en ?? ""),
    status: (body.status ?? "available") as FormValues["status"],
    publication_state: (body.publication_state ?? "draft") as FormValues["publication_state"],
    adoption_eligible: Boolean(body.adoption_eligible ?? body.type !== "sponsor"),
    sponsorship_eligible: Boolean(body.sponsorship_eligible ?? body.type === "sponsor"),
  };
}

function galleryValues(item: EditableGalleryItem, sort_order: number) {
  return {
    id: item.id,
    url: item.url ?? null,
    draft_path: item.draft_path ?? null,
    alt_zh: item.alt_zh,
    alt_en: item.alt_en || null,
    source: item.source,
    focal_x: item.focal_x,
    focal_y: item.focal_y,
    review_status: item.review_status,
    sort_order,
  };
}

function editorSnapshot(body: DraftBody) {
  const items = Array.isArray(body.gallery) ? (body.gallery as EditableGalleryItem[]) : [];
  return {
    ...editorValues(body),
    public_profile: toPublicProfileFields(body.public_profile as Animal["public_profile"]),
    image_url: body.image_url ?? null,
    draft_image_path: body.draft_image_path ?? null,
    image_focal_x: typeof body.image_focal_x === "number" ? body.image_focal_x : 50,
    image_focal_y: typeof body.image_focal_y === "number" ? body.image_focal_y : 50,
    gallery: items.map(galleryValues),
  };
}

// The edit route remounts the form after its first save. Retain only this navigation's
// local thumbnails until the canonical draft read has matched their private paths.
let createdDraft: { id: string; files: Map<string, File> } | undefined;
export function AnimalForm({
  existing,
  returnSearch,
  requestedPanel,
  recordListActorId,
}: AnimalFormProps) {
  const section = returnSearch?.section;
  const navigate = useNavigate();
  const { copy, language } = useAdminLanguage();
  const formCopy = useAdminCopy(animalFormCopy);
  const attention = useAdminCopy(animalListCopy).attention;
  const reviewMessages = useAdminCopy(reviewCopy);
  const [imageFile, setImageFile] = useState<File | null>(null);
  // Files already uploaded this session: a rebased or overtaken save keeps them in the form,
  // and the next save must reuse their draft paths rather than upload (and orphan) them again.
  const [uploadedPhotos] = useState<UploadedAnimalPhotos>(() => new WeakMap());
  const [gallery, setGallery] = useState<EditableGalleryItem[]>(() => existing?.gallery ?? []);
  const [mainPhotoError, setMainPhotoError] = useState("");
  const [savedMainFile, setSavedMainFile] = useState<File | null>(null);
  const [uploadStatus, setUploadStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [draftRevision, setDraftRevision] = useState(0);
  const [copyingVersion, setCopyingVersion] = useState(false);
  const [liveState, setLiveState] = useState(
    existing?.publication_state ?? (existing ? "published" : "draft"),
  );
  const [confirmRestore, setConfirmRestore] = useState<{ id: string; revision: number } | null>(
    null,
  );
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const baseline = useRef<DraftBody>(
    existing
      ? { ...existing, publication_state: existing.publication_state ?? "published" }
      : {
          type: section === "sponsor" ? undefined : section,
          adoption_eligible: section !== "sponsor",
          sponsorship_eligible: section === "sponsor",
        },
  );
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [review, setReview] = useState<SavedReview | null>(null);
  const [evidence, setEvidence] = useState<PublishRequest>({ source: "staff_on_site", note: "" });
  const [created] = useState(() =>
    existing && createdDraft?.id === existing.id ? createdDraft : undefined,
  );
  const previewFiles = useRef(created?.files ?? new Map<string, File>());
  const [reconciliation, setReconciliation] = useState<{
    body: DraftBody;
    conflicts: FieldConflict[];
    editorSnapshot?: boolean;
  } | null>(null);
  const editVersion = useRef(0);
  const previewRequest = useRef(0);
  const [preview, setPreview] = useState<{ revision: number; body: DraftBody } | null>(null);
  const invalidatePreview = useCallback(() => {
    previewRequest.current += 1;
    setPreview(null);
  }, []);
  const [savedImage, setSavedImage] = useState(existing?.image_url ?? null);
  const [savedDraftImage, setSavedDraftImage] = useState<string | null>(null);
  const [completion, setCompletion] = useState<{ message: string; at: number } | null>(null);
  useEffect(() => {
    setCompletion(null);
  }, [existing?.id, recordListActorId]);
  const [mainFocal, setMainFocal] = useState(() => ({
    x: clampAnimalFocal(existing?.image_focal_x ?? 50),
    y: clampAnimalFocal(existing?.image_focal_y ?? 50),
  }));
  const markDirty = () => {
    setCompletion(null);
    editVersion.current += 1;
    invalidatePreview();
  };
  const [publishing, setPublishing] = useState(false);
  const [publishStale, setPublishStale] = useState(false);
  const [publishMediaPending, setPublishMediaPending] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [versions, setVersions] = useState<PublishedVersion[]>([]);
  const [animalId] = useState(() => existing?.id ?? crypto.randomUUID());
  // One message at a time: a failure is announced as an alert in the error colour, a success as a status in the success colour.
  const [message, setMessage] = useState<{
    tone: "error" | "status" | "warning";
    text: string;
  } | null>(created ? { tone: "status", text: formCopy.draft.saved } : null);
  const setError = useCallback((text: string | null) => {
    setCompletion(null);
    setMessage(text === null ? null : { tone: "error", text });
  }, []);
  const setNotice = useCallback((text: string) => {
    setCompletion(null);
    setMessage({ tone: "status", text });
  }, []);
  // Not a failure: the save was refused because another editor moved the draft, and the
  // editor has already re-read it. The local edits are intact, so the next save can succeed.
  const setWarning = useCallback((text: string) => {
    setCompletion(null);
    setMessage({ tone: "warning", text });
  }, []);
  const [draftLoad, setDraftLoad] = useState<"loading" | "ready" | "failed">(
    existing ? "loading" : "ready",
  );
  // The allowlisted fields the public site actually renders. Kept in
  // local state rather than the react-hook-form schema because they are stored
  // as one jsonb column, validated as a whole, and rejected as a whole.
  const [profileFields, setProfileFields] = useState<PublicProfileFields>(() =>
    toPublicProfileFields(existing?.public_profile),
  );
  // Public-profile failures as the reader rejected them. The localized messages are derived from
  // these issues on render, so switching the admin language re-renders the same explanation
  // instead of leaving the previous language's sentence in place.
  const [profileIssues, setProfileIssues] = useState<PublicProfileIssue[]>([]);
  const profileDetailsRef = useRef<HTMLDetailsElement | null>(null);
  const profileCopy = useAdminCopy(animalProfileCopy);
  const setProfileField = (key: keyof PublicProfileFields, value: string) => {
    markDirty();
    setProfileIssues((current) => current.filter((issue) => issue.field !== key));
    setProfileFields((current) => ({ ...current, [key]: value }) as PublicProfileFields);
  };
  const animalSchema = useMemo(
    () =>
      buildAnimalSchema({
        name: copy.form.errors.name,
        type: formCopy.editor.typeRequired,
        gender: formCopy.editor.genderRequired,
      }),
    [copy.form.errors.name, formCopy.editor.typeRequired, formCopy.editor.genderRequired],
  );

  const {
    register,
    setValue,
    watch,
    handleSubmit,
    reset,
    setError: setFieldError,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(animalSchema),
    defaultValues: editorValues(baseline.current),
  });

  const localSnapshot = {
    ...editorValues(watch()),
    public_profile: profileFields,
    image_url: savedImage,
    draft_image_path: imageFile ?? savedDraftImage,
    image_focal_x: mainFocal.x,
    image_focal_y: mainFocal.y,
    gallery: gallery.map((item, index) => ({
      ...galleryValues(item, index),
      ...(item.file && { file: item.file }),
    })),
  };
  const dirty =
    !!reconciliation || !sameDraftValue(localSnapshot, editorSnapshot(baseline.current));
  const listSection = section ?? existing?.type ?? "cat";
  const fallbackListHref = `/admin?section=${encodeURIComponent(listSection)}`;
  const expectedListHref =
    recordListHref("animals", animalEditorListHref({ ...returnSearch, section: listSection })) ??
    fallbackListHref;
  const listReturn = existing
    ? readRecordListReturn("animals", recordListActorId, existing.id, expectedListHref)
    : null;
  const listBackHref = listReturn?.href ?? expectedListHref;
  const nextRecordHref = listReturn?.nextId
    ? recordLinkFromList(
        listReturn.href,
        `/admin/animals/${encodeURIComponent(listReturn.nextId)}/edit`,
      )
    : undefined;
  const published =
    liveState === "published" && versions.some((version) => version.revision === draftRevision);
  const blockedReview =
    review?.classification === "demo" || review?.classification === "needs_review" ? review : null;
  const leaveDialog = useLeaveConfirm({ dirty, consequence: formCopy.leaveConfirm });
  const photoReady = hasPublishablePhoto({ savedImage, savedDraftImage, gallery });
  const profileReady = !!localSnapshot.description?.trim();
  const framingTarget = useMemo(
    () =>
      existing &&
      !existing.retired_at &&
      liveState === "published" &&
      (existing.type === "cat" || existing.type === "dog") &&
      existing.image_url?.startsWith("https://")
        ? { id: existing.id, source: existing.image_url }
        : undefined,
    [existing, liveState],
  );
  useEffect(() => {
    if (
      draftLoad !== "ready" ||
      !requestedPanel ||
      ![
        "animal-photo",
        "animal-photo-framing",
        "animal-description",
        "animal-publish-panel",
      ].includes(requestedPanel)
    )
      return;
    const frame = window.requestAnimationFrame(() => {
      const panel = document.getElementById(
        requestedPanel === "animal-photo-framing" && !framingTarget
          ? "animal-photo"
          : requestedPanel === "animal-publish-panel" && !draftRevision
            ? "animal-publish-readiness"
            : requestedPanel,
      );
      panel?.focus?.({ preventScroll: true });
      panel?.scrollIntoView?.({ block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [draftLoad, requestedPanel, framingTarget, draftRevision]);

  const applyBody = useCallback(
    (body: DraftBody) => {
      setSavedImage(typeof body.image_url === "string" ? body.image_url : null);
      setSavedDraftImage(typeof body.draft_image_path === "string" ? body.draft_image_path : null);
      setMainFocal({
        x: clampAnimalFocal(typeof body.image_focal_x === "number" ? body.image_focal_x : 50),
        y: clampAnimalFocal(typeof body.image_focal_y === "number" ? body.image_focal_y : 50),
      });
      setProfileFields(toPublicProfileFields(body.public_profile as Animal["public_profile"]));
      const nextGallery = Array.isArray(body.gallery)
        ? (body.gallery as EditableGalleryItem[])
        : [];
      setGallery(
        nextGallery.map((item) => ({
          ...item,
          previewFile: item.draft_path ? previewFiles.current.get(item.draft_path) : undefined,
        })),
      );
      setImageFile(null);
      setSavedMainFile(
        typeof body.draft_image_path === "string"
          ? (previewFiles.current.get(body.draft_image_path) ?? null)
          : null,
      );
      reset(editorValues(body));
    },
    [reset],
  );
  function applyEditorSnapshot(snapshot: DraftBody) {
    const file = snapshot.draft_image_path instanceof File ? snapshot.draft_image_path : null;
    applyBody({
      ...snapshot,
      draft_image_path: file ? baseline.current.draft_image_path : snapshot.draft_image_path,
    });
    setProfileFields(snapshot.public_profile as PublicProfileFields);
    setImageFile(file);
  }
  const receiveMetadata = useCallback((result: AnimalEditorRead) => {
    setVersions(result.versions ?? []);
    setReview(result.review ?? null);
    setPhotoUrls(result.draft_photo_urls ?? {});
    if (result.animal?.publication_state) setLiveState(result.animal.publication_state);
  }, []);
  const hasExisting = Boolean(existing);
  // Read inside the effect without making a language change reload the draft.
  const draftLoadError = useRef(formCopy.draft.loadError);
  draftLoadError.current = formCopy.draft.loadError;
  useEffect(() => {
    if (!hasExisting) return;
    let cancelled = false;
    void readAnimalEditor(animalId)
      .then((result) => {
        if (cancelled) return;
        if (createdDraft?.id === animalId) createdDraft = undefined;
        receiveMetadata(result);
        setDraftLoad("ready");
        const body =
          result.draft?.body ??
          (result.animal
            ? {
                ...result.animal,
                publication_state: result.animal.publication_state ?? "published",
              }
            : null);
        if (body) {
          baseline.current = body;
          setDraftRevision(result.draft?.revision ?? 0);
          applyBody(body);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setDraftLoad("failed");
        setError(draftLoadError.current);
      });
    return () => {
      cancelled = true;
    };
  }, [animalId, hasExisting, applyBody, receiveMetadata, setError, reloadCount]);

  async function copyVersion(versionId: string) {
    if (copyingVersion) return;
    invalidatePreview();
    setCopyingVersion(true);
    try {
      const result = await fetchAdminJson<{ revision: number }>("/api/admin/animals/publication/", {
        method: "POST",
        // The restore replaces the whole draft, so it names the revision it replaces (BUG-22).
        body: JSON.stringify({
          kind: "copy",
          animal_id: animalId,
          version_id: versionId,
          expected_revision: draftRevision,
        }),
      });
      setDraftRevision(result.revision);
      invalidatePreview();
      setNotice(formCopy.versions.copied);
      setReconciliation(null);
      setPublishStale(false);
      setPublishMediaPending(false);
      setDraftLoad("loading");
      setCopyingVersion(false);
      setReloadCount((count) => count + 1);
    } catch (error) {
      setError(
        error instanceof AdminApiError && error.status === 409
          ? formCopy.versions.copyConflict
          : formCopy.versions.copyFailed,
      );
      setCopyingVersion(false);
    }
  }
  function optionalText(value?: string) {
    const trimmed = value?.trim();
    return trimmed ? trimmed : null;
  }

  // A save that fails the schema never reaches onSubmit, where the age rule lives, so the age
  // note only appeared on the next attempt. Report it with the other field notes instead.
  function reportMissingAge() {
    if (!derivedPublicAge(profileFields.birthday) && !watch("age")?.trim()) {
      setFieldError("age", { message: profileCopy.age.required });
    }
  }
  async function onSubmit(values: FormValues) {
    if (saving || publishing || reconciliation || (draftRevision > 0 && !dirty)) return;
    invalidatePreview();
    const submittedVersion = editVersion.current;
    if (gallery.length > ANIMAL_GALLERY_LIMIT) {
      setError(formCopy.upload.limit);
      return;
    }
    for (const [index, item] of gallery.entries()) {
      const field = !item.alt_zh?.trim() ? "altZh" : !item.source?.trim() ? "source" : null;
      if (field) {
        setError(formCopy.upload.missing(index + 1, formCopy.gallery[field]));
        document.getElementById(`gallery-${item.id}-${field}`)?.focus();
        return;
      }
    }
    setUploadStatus(formCopy.upload.savingDraft);
    setSaving(true);
    setError(null);

    // Validated through the public reader, so anything accepted here is
    // something the public page will actually render. Without this a save
    // succeeds, the reader strips the value, and the field is silently blank in
    // public with nothing to explain why. The rejection now names the failing
    // field and the actual problem (over the limit, a future date, contact
    // details), opens the public-information disclosure and focuses that field,
    // instead of printing every rule at the bottom of the page.
    const profileResult = buildPublicProfile(profileFields);
    if (!profileResult.ok) {
      setProfileIssues(profileResult.errors);
      setError(publicProfileErrorMessages(profileResult.errors, language).summary);
      const firstIssue = profileResult.errors[0];
      if (profileDetailsRef.current) profileDetailsRef.current.open = true;
      if (firstIssue) {
        const control = document.getElementById(publicProfileFieldId(firstIssue.field));
        control?.focus({ preventScroll: true });
        control?.scrollIntoView?.({ behavior: "instant", block: "center" });
      }
      setSaving(false);
      return;
    }
    setProfileIssues([]);

    // A recorded birthday is the only age source the public page uses. When the manual age
    // fields are blank, derive the canonical Hong Kong age here so the saved draft carries what
    // visitors will see (and its English column); text staff typed themselves is never
    // overwritten. Values are updated before the payload is built, and the post-save body the
    // editor applies brings the same values back into the fields.
    const derivedAge = derivedPublicAge(profileFields.birthday);
    if (derivedAge) {
      if (!values.age?.trim()) values.age = derivedAge.zh;
      if (!values.age_en?.trim()) values.age_en = derivedAge.en;
    } else if (!values.age?.trim()) {
      setFieldError("age", { message: profileCopy.age.required });
      document.getElementById("animal-age")?.focus();
      setSaving(false);
      return;
    }

    const previousImageUrl = savedImage;
    const image_url = previousImageUrl;
    // A fresh private upload is tracked until a committed draft attaches it.
    // An ambiguous save response cannot safely prove that the object is orphaned.
    let uploadedPath: string | null = null;

    // For a new animal the id is decided here and then written in the insert
    // below. Previously this UUID was generated for the object path only and
    // never sent, so Postgres minted a different id via gen_random_uuid() and
    // every new animal's photo lived under a UUID unrelated to its own row --
    // which makes the object unattributable and a later reference check or
    // cleanup impossible. The column keeps its default; supplying the id simply
    // makes the row and its photographs agree.
    // animalId is stable for this draft session.

    if (imageFile) {
      setUploadStatus(formCopy.upload.uploading(imageFile.name));
      const uploaded = await uploadAnimalPhotoOnce(uploadedPhotos, { animalId, file: imageFile });
      if (!uploaded.ok) {
        setError(formCopy.upload.failed(imageFile.name));
        setSaving(false);
        return;
      }
      uploadedPath = uploaded.path;
      previewFiles.current.set(uploaded.path, imageFile);
      // Private draft object is promoted to an immutable public path only after publish.
    }

    const preparedGallery: EditableGalleryItem[] = [];
    for (const [sort_order, item] of gallery.entries()) {
      let draft_path = item.draft_path;
      if (item.file) {
        setUploadStatus(formCopy.upload.uploading(item.file.name));
        const uploaded = await uploadAnimalPhotoOnce(uploadedPhotos, { animalId, file: item.file });
        if (!uploaded.ok) {
          setError(formCopy.upload.failed(item.file.name));
          setSaving(false);
          return;
        }
        draft_path = uploaded.path;
        previewFiles.current.set(uploaded.path, item.file);
      }
      preparedGallery.push({
        id: item.id,
        url: item.url,
        draft_path,
        alt_zh: item.alt_zh.trim(),
        alt_en: item.alt_en?.trim() || null,
        source: item.source.trim(),
        focal_x: item.focal_x,
        focal_y: item.focal_y,
        review_status: item.review_status,
        sort_order,
      });
    }
    const payload = {
      name: values.name.trim(),
      name_en: optionalText(values.name_en),
      type: values.type,
      gender: values.gender,
      age: (values.age ?? "").trim(),
      age_en: optionalText(values.age_en),
      notes: optionalText(values.notes),
      notes_en: optionalText(values.notes_en),
      description: optionalText(values.description),
      description_en: optionalText(values.description_en),
      status: values.status,
      publication_state: values.publication_state,
      adoption_eligible: values.adoption_eligible,
      sponsorship_eligible: values.sponsorship_eligible,
      public_profile: profileResult.profile,
      image_url,
      draft_image_path: uploadedPath ?? savedDraftImage,
      image_focal_x: mainFocal.x,
      image_focal_y: mainFocal.y,
      gallery: preparedGallery,
    };

    setUploadStatus(formCopy.upload.savingDraft);
    const outcome = await saveAnimalDraft({
      save: () =>
        fetchAdminJson<{ kind: string; revision: number }>("/api/admin/animals/publication/", {
          method: "POST",
          body: JSON.stringify({
            kind: "save",
            animal_id: animalId,
            expected_revision: draftRevision,
            body: payload,
          }),
        }),
      // A new revision alone cannot identify another editor's changes.
      readDraft: async () => {
        const result = await readAnimalEditor(animalId);
        receiveMetadata(result);
        return result;
      },
    });
    if (outcome.status === "invalid") {
      setError(formCopy.upload.invalidDraft);
      setSaving(false);
      return;
    }
    if (outcome.status === "failed") {
      setError(
        imageFile || gallery.some((item) => item.file)
          ? formCopy.upload.attachingFailed
          : copy.form.saveError,
      );
      setSaving(false);
      return;
    }
    setDraftRevision(outcome.revision);
    setPublishMediaPending(false);
    setPublishStale(false);
    setPublishError(null);
    if (outcome.status === "rebased") {
      const { merged, conflicts } = mergeAnimalDraft(baseline.current, payload, outcome.body);
      baseline.current = outcome.body;
      if (conflicts.length) setReconciliation({ body: merged, conflicts });
      else applyBody(merged);
      setWarning(formCopy.editor.merged);
      setSaving(false);
      return;
    }
    baseline.current = payload;
    if (!blockedReview) setReview(null);
    if (editVersion.current === submittedVersion) applyBody(payload);
    if (!existing && submittedVersion === editVersion.current) {
      createdDraft = { id: animalId, files: previewFiles.current };
      await navigate({
        to: "/admin/animals/$id/edit",
        params: { id: animalId },
        search: returnSearch,
        replace: true,
        ignoreBlocker: true,
      });
    }
    if (existing) {
      setMessage(null);
      setCompletion({ message: formCopy.draft.saved, at: Date.now() });
    } else {
      setNotice(formCopy.draft.saved);
    }
    setSaving(false);
    return;
  }

  async function previewDraft() {
    if (dirty || saving) return;
    const request = ++previewRequest.current;
    setPreview(null);
    setMessage(null);
    try {
      const result = await fetchAdminJson<{
        preview_id: string;
        revision: number;
        body: Record<string, unknown>;
      }>("/api/admin/animals/publication/", {
        method: "POST",
        body: JSON.stringify({ kind: "preview", animal_id: animalId }),
      });
      if (request !== previewRequest.current) return;
      if (result.revision !== draftRevision) {
        reloadPublication();
        return;
      }
      setPreview({ revision: result.revision, body: result.body });
      setNotice(formCopy.publish.previewCreated);
    } catch {
      if (request === previewRequest.current) setError(formCopy.publish.previewFailed);
    }
  }

  function goToPublishPanel() {
    const panel = document.getElementById("animal-publish-panel");
    if (!panel) return;
    panel.scrollIntoView?.({ behavior: "smooth", block: "start" });
    panel.focus?.({ preventScroll: true });
  }

  function reloadPublication(stale = true) {
    invalidatePreview();
    setPublishStale(stale);
    setDraftLoad("loading");
    setReloadCount((count) => count + 1);
  }
  async function publishWithReview({ source, note }: PublishRequest) {
    if (dirty || saving || publishing || published || blockedReview) return;
    setPublishing(true);
    setPublishError(null);
    setPublishStale(false);
    // "Draft saved; the public information has not changed" stops being true once this succeeds.
    setMessage(null);
    setCompletion(null);
    invalidatePreview();
    try {
      const result = await fetchAdminJson<{ version_id: string; media_pending?: boolean }>(
        "/api/admin/animals/publication/",
        {
          method: "POST",
          body: JSON.stringify({
            kind: "publish_with_review",
            animal_id: animalId,
            expected_revision: draftRevision,
            source,
            note,
          }),
        },
      );
      setVersions((previous) => [
        { id: result.version_id, revision: draftRevision },
        ...previous.filter((version) => version.id !== result.version_id),
      ]);
      setLiveState("published");
      setPublishMediaPending(Boolean(result.media_pending));
      setCompletion({
        message: result.media_pending
          ? formCopy.publish.recordPublishedMediaPending
          : formCopy.publish.recordPublished,
        at: Date.now(),
      });
    } catch (error) {
      if (
        error instanceof AdminApiError &&
        (error.status === 409 || error.code === "review_required")
      ) {
        reloadPublication(
          error.code !== "review_unpublishable" && error.code !== "review_required",
        );
      } else {
        setPublishError(formCopy.publish.failed);
      }
    } finally {
      setPublishing(false);
    }
  }

  async function markUnpublishable() {
    if (dirty || saving || publishing || blockedReview) return;
    setPublishing(true);
    setPublishError(null);
    try {
      await fetchAdminJson("/api/admin/animals/publication/", {
        method: "POST",
        body: JSON.stringify({
          kind: "mark_unpublishable",
          classification: "demo",
          animal_id: animalId,
          expected_revision: draftRevision,
        }),
      });
      setReview({ classification: "demo", evidence: "" });
      setPublishStale(false);
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 409) reloadPublication();
      else setPublishError(formCopy.publish.failed);
    } finally {
      setPublishing(false);
    }
  }

  async function unpublish() {
    setError(null);
    invalidatePreview();
    setPublishing(true);
    try {
      const result = await fetchAdminJson<{
        revision: number;
        publication_state: "unpublished" | "draft";
      }>("/api/admin/animals/publication/", {
        method: "POST",
        body: JSON.stringify({
          kind: "unpublish",
          animal_id: animalId,
          expected_revision: draftRevision,
        }),
      });
      setLiveState(result.publication_state);
      setValue("publication_state", result.publication_state);
      setDraftRevision(result.revision);
      baseline.current = { ...baseline.current, publication_state: result.publication_state };
      setReconciliation((pending) =>
        pending
          ? { ...pending, body: { ...pending.body, publication_state: result.publication_state } }
          : null,
      );
      invalidatePreview();
      setPublishMediaPending(false);
      setPublishError(null);
      setCompletion({ message: formCopy.editor.hidden, at: Date.now() });
    } catch (error) {
      if (!(error instanceof AdminApiError && error.status === 409))
        throw new Error(formCopy.editor.hideFailed);
      let latest: AnimalEditorRead;
      try {
        latest = await readAnimalEditor(animalId);
      } catch {
        throw new Error(formCopy.draft.loadError);
      }
      if (!latest.draft) throw new Error(formCopy.draft.loadError);
      const { body, revision } = latest.draft;
      const local = reconciliation
        ? reconciliation.editorSnapshot
          ? reconciliation.body
          : editorSnapshot(reconciliation.body)
        : localSnapshot;
      const { merged, conflicts } = mergeAnimalDraft(
        editorSnapshot(baseline.current),
        local,
        editorSnapshot(body),
        reconciliation?.conflicts,
      );
      receiveMetadata(latest);
      baseline.current = body;
      setDraftRevision(revision);
      invalidatePreview();
      if (conflicts.length) setReconciliation({ body: merged, conflicts, editorSnapshot: true });
      else {
        setReconciliation(null);
        applyEditorSnapshot(merged);
      }
      if (latest.animal?.publication_state === "unpublished") {
        setCompletion({ message: formCopy.editor.hidden, at: Date.now() });
        return;
      }
      throw new Error(formCopy.editor.hideChanged(revision));
    } finally {
      setPublishing(false);
    }
  }
  function conflictLabel(key: string) {
    const profileKey = key.split(".")[1];
    if (profileKey && isPublicProfileField(profileKey))
      return publicProfileLabel(profileKey, language);
    const labels: Record<string, string> = {
      name: copy.form.chineseName,
      name_en: copy.form.englishName,
      age: copy.form.chineseAge,
      age_en: copy.form.englishAge,
      description: copy.form.chineseDescription,
      description_en: copy.form.englishDescription,
      notes: copy.form.chineseNotes,
      notes_en: copy.form.englishNotes,
      type: copy.form.type,
      gender: copy.form.gender,
      status: copy.form.status,
      adoption_eligible: formCopy.listing.adoption,
      sponsorship_eligible: formCopy.listing.sponsorship,
      gallery: formCopy.gallery.legend,
      draft_image_path: copy.form.photo,
      image_url: copy.form.photo,
      image_focal_x: formCopy.upload.cropX,
      image_focal_y: formCopy.upload.cropY,
      publication_state: formCopy.publication.label,
    };
    return labels[key] ?? key;
  }
  function conflictValue(key: string, value: unknown): string {
    if (Array.isArray(value))
      return value.length ? JSON.stringify(value, null, 2) : formCopy.editor.empty;
    if (value instanceof File) return value.name;
    if (key === "draft_image_path" || key === "image_url")
      return typeof value === "string"
        ? (value.split("/").pop() ?? copy.form.photo)
        : formCopy.editor.empty;
    if (key === "image_focal_x" || key === "image_focal_y")
      return value == null ? formCopy.editor.empty : `${value}%`;
    return value == null || value === "" ? formCopy.editor.empty : String(value);
  }
  const estimate = watch("age") ?? "";
  const parsedEstimate = simpleEstimatedAge.exec(estimate);
  const [preferredUnit, setPreferredUnit] = useState(estimatedAgeUnits.months);
  const estimateUnit = parsedEstimate?.[2] ?? preferredUnit;
  const isLegacyEstimate = Boolean(estimate && !parsedEstimate);
  const visible = isPubliclyVisibleStatus(watch("status")) && !existing?.retired_at;
  const publicLinks = [];
  if (visible && watch("adoption_eligible") && ["cat", "dog"].includes(watch("type")))
    publicLinks.push({
      href: `/animals/${watch("type")}/${animalId}`,
      label: formCopy.editor.adoptionLink,
    });
  if (visible && watch("sponsorship_eligible"))
    publicLinks.push({ href: `/sponsors/${animalId}`, label: formCopy.editor.sponsorLink });
  function resolveField(conflict: FieldConflict, selected: unknown) {
    if (!reconciliation) return;
    const body = chooseDraftValue(reconciliation.body, conflict.key, selected);
    const conflicts = reconciliation.conflicts.filter((item) => item.key !== conflict.key);
    if (conflicts.length) setReconciliation({ ...reconciliation, body, conflicts });
    else {
      if (reconciliation.editorSnapshot) applyEditorSnapshot(body);
      else applyBody(body);
      setReconciliation(null);
    }
  }
  const field =
    "w-full border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] rounded-lg px-3 py-2 text-sm shadow-sm placeholder:text-[var(--color-text-faint)] focus:outline-none focus:border-[var(--color-primary)] focus:ring-2 focus:ring-[var(--color-primary-highlight)]";
  const selectField = `${field} cursor-pointer`;
  const optionStyle = {
    backgroundColor: "var(--color-surface)",
    color: "var(--color-text)",
  };

  const typeOptions = [
    { value: "cat", label: copy.animalType.cat },
    { value: "dog", label: copy.animalType.dog },
  ] as const;
  const genderOptions = [
    { value: "female", label: copy.gender.female },
    { value: "male", label: copy.gender.male },
  ] as const;
  const statusOptions = [
    { value: "available", label: copy.animalStatus.available },
    { value: "adopted", label: copy.animalStatus.adopted },
    { value: "fostered", label: copy.animalStatus.fostered },
  ] as const;
  // The canonical age the public page would show for the entered birthday, used as the hint
  // under the manual age fields (and null when the birthday is empty, malformed or in the
  // future; the public-information validation reports those cases).
  const derivedAgeHint = derivedPublicAge(profileFields.birthday);
  // A typed estimate that disagrees with the birthday would be saved but never shown publicly;
  // warn while staff are editing instead of saving the mismatch silently.
  const ageConflict = ageEstimateConflictsWithBirthday(estimate, derivedAgeHint);
  const ageHintIds = derivedAgeHint
    ? ageConflict
      ? "animal-age-hint animal-age-conflict"
      : "animal-age-hint"
    : undefined;
  const { fieldErrors: profileFieldErrors } = publicProfileErrorMessages(profileIssues, language);
  // One public-profile field's rejection, rendered directly under the control. `role="alert"`
  // announces it when it appears, and the control points at the id through aria-describedby.
  const profileFieldError = (key: keyof PublicProfileFields) => {
    const message = profileFieldErrors[key];
    if (!message) return null;
    return (
      <p
        role="alert"
        id={`${publicProfileFieldId(key)}-error`}
        className="text-[var(--color-error)] text-xs mt-1"
      >
        {message}
      </p>
    );
  };

  if (draftLoad !== "ready")
    return (
      <section aria-busy={draftLoad === "loading"} className="space-y-3 p-6">
        <p role={draftLoad === "failed" ? "alert" : "status"}>
          {draftLoad === "loading" ? formCopy.draft.loading : formCopy.draft.loadFailed}
        </p>
        {draftLoad === "failed" && (
          <Button
            variant="outline"
            type="button"
            onClick={() => {
              setDraftLoad("loading");
              setReloadCount((count) => count + 1);
            }}
          >
            {formCopy.draft.reload}
          </Button>
        )}
      </section>
    );

  return (
    <>
      {leaveDialog}
      <ConfirmActionDialog
        open={!!confirmRestore}
        onOpenChange={(open) => {
          if (!open) setConfirmRestore(null);
        }}
        title={formCopy.editor.restore}
        consequence={formCopy.editor.restoreHint}
        confirmLabel={
          confirmRestore
            ? formCopy.editor.restoreVersion(confirmRestore.revision)
            : formCopy.editor.restore
        }
        destructive
        reason="none"
        onConfirm={async () => {
          if (confirmRestore) await copyVersion(confirmRestore.id);
        }}
      />
      <ConfirmActionDialog
        open={confirmUnpublish}
        onOpenChange={setConfirmUnpublish}
        title={formCopy.editor.hide}
        consequence={formCopy.editor.hideHint}
        confirmLabel={formCopy.editor.hide}
        destructive
        reason="none"
        onConfirm={unpublish}
      />
      {completion && (
        <FocusCompletion
          variant="record"
          announce={!published}
          message={completion.message}
          focusKey={completion.at}
          onNext={
            nextRecordHref && !dirty && !saving && !publishing
              ? () => {
                  if (existing && listReturn?.nextId)
                    advanceRecordListSelection(
                      "animals",
                      recordListActorId,
                      existing.id,
                      listReturn.nextId,
                    );
                  setCompletion(null);
                  void navigate({ href: nextRecordHref });
                }
              : undefined
          }
          onBack={
            !dirty && !saving && !publishing
              ? () => {
                  setCompletion(null);
                  void navigate({ href: listBackHref });
                }
              : undefined
          }
          className="max-w-6xl"
        />
      )}
      <div className="grid max-w-6xl items-start gap-5 pb-32 xl:grid-cols-[minmax(0,1fr)_340px] xl:pb-0">
        <div className="min-w-0 space-y-4">
          {/* Where staff look after saving or publishing: the state of the record, at the top. */}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {existing && (
              <span title={existing.id}>
                {animalListCopy[language].reference} · {animalDisplayReference(existing)}
              </span>
            )}
            <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-2)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-panel)]">
              {formCopy.publication[liveState]}
            </span>
            {(existing || dirty) && (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                  dirty
                    ? "border-[var(--color-warning)] text-[var(--color-warning)]"
                    : "border-[var(--color-success)] text-[var(--color-success)]"
                }`}
              >
                {dirty ? formCopy.editor.unsaved : formCopy.editor.saved}
              </span>
            )}
          </div>
          {existing && returnSearch?.attention && (
            <button
              type="button"
              disabled={saving || publishing || copyingVersion}
              className="min-h-11 text-sm font-medium underline"
              onClick={() =>
                navigate({
                  to: "/admin",
                  search: { ...returnSearch, section: section ?? existing.type },
                })
              }
            >
              {attention.back}
            </button>
          )}
          <form
            id="animal-editor"
            onChange={markDirty}
            onSubmit={handleSubmit(onSubmit, reportMissingAge)}
            noValidate
            className="space-y-5"
          >
            <fieldset
              disabled={saving || publishing || copyingVersion || !!reconciliation}
              className="min-w-0 space-y-4"
            >
              <fieldset className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
                <legend className="px-2 text-sm font-bold text-[var(--color-panel)]">
                  {formCopy.editor.basics}
                </legend>
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="block text-sm font-medium mb-1">
                      {copy.form.chineseName}
                    </label>
                    <input
                      {...register("name")}
                      aria-label={copy.form.chineseName}
                      aria-invalid={Boolean(errors.name) || undefined}
                      placeholder={copy.form.namePlaceholder}
                      className={field}
                    />
                    {errors.name && (
                      <p role="alert" className="text-[var(--color-error)] text-xs mt-1">
                        {errors.name.message}
                      </p>
                    )}
                  </div>
                </div>
                <div className="grid gap-4 md:grid-cols-3">
                  <div>
                    <label htmlFor="animal-type" className="block text-sm font-medium mb-1">
                      {copy.form.type}
                    </label>
                    <select
                      id="animal-type"
                      aria-invalid={Boolean(errors.type) || undefined}
                      aria-describedby={errors.type ? "animal-type-error" : undefined}
                      defaultValue={
                        existing?.type ?? (section === "sponsor" ? "" : (section ?? ""))
                      }
                      {...register("type")}
                      className={selectField}
                    >
                      <option value="" disabled>
                        {formCopy.editor.chooseType}
                      </option>
                      {typeOptions.map((option) => (
                        <option
                          key={option.value}
                          value={option.value}
                          disabled={Boolean("disabled" in option && option.disabled)}
                          style={optionStyle}
                        >
                          {option.label}
                        </option>
                      ))}
                    </select>
                    {errors.type && (
                      <p
                        id="animal-type-error"
                        role="alert"
                        className="text-[var(--color-error)] text-xs mt-1"
                      >
                        {errors.type.message}
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="animal-gender" className="block text-sm font-medium mb-1">
                      {copy.form.gender}
                    </label>
                    <select
                      id="animal-gender"
                      aria-invalid={Boolean(errors.gender) || undefined}
                      aria-describedby={errors.gender ? "animal-gender-error" : undefined}
                      defaultValue={existing?.gender ?? ""}
                      {...register("gender")}
                      className={selectField}
                    >
                      <option value="" disabled>
                        {formCopy.editor.chooseGender}
                      </option>
                      {genderOptions.map((option) => (
                        <option
                          key={option.value}
                          value={option.value}
                          disabled={Boolean("disabled" in option && option.disabled)}
                          style={optionStyle}
                        >
                          {option.label}
                        </option>
                      ))}
                    </select>
                    {errors.gender && (
                      <p
                        id="animal-gender-error"
                        role="alert"
                        className="text-[var(--color-error)] text-xs mt-1"
                      >
                        {errors.gender.message}
                      </p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="animal-status" className="block text-sm font-medium mb-1">
                      {copy.form.status}
                    </label>
                    <select id="animal-status" {...register("status")} className={selectField}>
                      {statusOptions.map((option) => (
                        <option
                          key={option.value}
                          value={option.value}
                          disabled={Boolean("disabled" in option && option.disabled)}
                          style={optionStyle}
                        >
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-sm font-medium" htmlFor="profile-birthday">
                      {formCopy.profile.birthday}
                    </label>
                    <input
                      id="profile-birthday"
                      type="date"
                      className={field}
                      value={profileFields.birthday}
                      onChange={(e) => setProfileField("birthday", e.target.value)}
                      aria-invalid={Boolean(profileFieldErrors.birthday)}
                      aria-describedby={
                        profileFieldErrors.birthday
                          ? "profile-birthday-error"
                          : "profile-birthday-hint"
                      }
                    />
                    {profileFieldError("birthday")}
                    {/* Age is derived from this one source rather than kept as a second
                copy that can disagree with it. */}
                    <p
                      id="profile-birthday-hint"
                      className="mt-1 text-xs text-[var(--color-text-muted)]"
                    >
                      {formCopy.profile.birthdayHint}
                    </p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1" htmlFor="animal-age">
                      {copy.form.chineseAge}
                    </label>
                    {isLegacyEstimate ? (
                      <>
                        <input
                          {...register("age")}
                          id="animal-age"
                          aria-describedby={["legacy-age-hint", ageHintIds]
                            .filter(Boolean)
                            .join(" ")}
                          aria-invalid={ageConflict || undefined}
                          className={field}
                        />
                        <p
                          id="legacy-age-hint"
                          className="mt-1 text-xs text-[var(--color-text-muted)]"
                        >
                          {profileCopy.age.legacy}
                        </p>
                      </>
                    ) : (
                      <div className="flex gap-2">
                        <input
                          id="animal-age"
                          type="number"
                          min="0"
                          step="1"
                          className={field}
                          value={parsedEstimate?.[1] ?? ""}
                          aria-describedby={ageHintIds}
                          aria-invalid={ageConflict || undefined}
                          onChange={(event) => {
                            const amount = event.target.value;
                            if (/^\d*$/.test(amount))
                              setValue("age", amount ? amount + estimateUnit : "", {
                                shouldDirty: true,
                              });
                          }}
                        />
                        <select
                          aria-label={profileCopy.age.unit}
                          className={selectField}
                          value={estimateUnit === estimatedAgeUnits.years ? "years" : "months"}
                          onChange={(event) => {
                            const unit =
                              event.target.value === "years"
                                ? estimatedAgeUnits.years
                                : estimatedAgeUnits.months;
                            setPreferredUnit(unit);
                            if (parsedEstimate)
                              setValue("age", parsedEstimate[1] + unit, {
                                shouldDirty: true,
                              });
                          }}
                        >
                          <option value="months">{profileCopy.age.months}</option>
                          <option value="years">{profileCopy.age.years}</option>
                        </select>
                      </div>
                    )}
                    {errors.age && (
                      <p role="alert" className="text-[var(--color-error)] text-xs mt-1">
                        {errors.age.message}
                      </p>
                    )}
                    {derivedAgeHint && (
                      <p
                        id="animal-age-hint"
                        className="text-[var(--color-text-muted)] text-xs mt-1"
                      >
                        {profileCopy.age.derived(
                          language === "en" ? derivedAgeHint.en : derivedAgeHint.zh,
                        )}{" "}
                        {profileCopy.age.derivedWins}
                      </p>
                    )}
                    {derivedAgeHint && ageConflict && (
                      <p
                        id="animal-age-conflict"
                        role="status"
                        className="mt-1 rounded-md border border-[var(--color-warning)] bg-[var(--color-warning-highlight)] px-2 py-1 text-xs text-[var(--color-warning)]"
                      >
                        {profileCopy.age.conflict(
                          language === "en"
                            ? publicAgePresentation({ age: estimate }).en
                            : estimate.trim(),
                          language === "en" ? derivedAgeHint.en : derivedAgeHint.zh,
                        )}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">
                      {copy.form.chineseNotes}
                    </label>
                    <input
                      {...register("notes")}
                      aria-label={copy.form.chineseNotes}
                      placeholder={copy.form.notesPlaceholder}
                      className={field}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium mb-1">
                      {copy.form.chineseDescription}
                    </label>
                    <textarea
                      id="animal-description"
                      {...register("description")}
                      aria-label={copy.form.chineseDescription}
                      rows={4}
                      placeholder={copy.form.descriptionPlaceholder}
                      className={field}
                    />
                  </div>
                </div>
              </fieldset>

              <details className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
                <summary className="px-2 text-sm font-bold text-[var(--color-panel)]">
                  {copy.form.englishGroup}
                </summary>
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="block text-sm font-medium mb-1">
                      {copy.form.englishName}
                    </label>
                    <input
                      {...register("name_en")}
                      aria-label={copy.form.englishName}
                      placeholder={copy.form.englishNamePlaceholder}
                      className={field}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">{copy.form.englishAge}</label>
                    <input
                      {...register("age_en")}
                      aria-label={copy.form.englishAge}
                      placeholder={copy.form.englishAgePlaceholder}
                      className={field}
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium mb-1">
                      {copy.form.englishNotes}
                    </label>
                    <input
                      {...register("notes_en")}
                      aria-label={copy.form.englishNotes}
                      placeholder={copy.form.englishNotesPlaceholder}
                      className={field}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium mb-1">
                      {copy.form.englishDescription}
                    </label>
                    <textarea
                      {...register("description_en")}
                      aria-label={copy.form.englishDescription}
                      rows={4}
                      placeholder={copy.form.englishDescriptionPlaceholder}
                      className={field}
                    />
                  </div>
                </div>
              </details>

              <fieldset className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
                <legend className="px-2 text-sm font-bold text-[var(--color-panel)]">
                  {copy.form.adminGroup}
                </legend>
                {/* Adoption and sponsorship are independent: both may be ticked, and an
            animal with neither is visible to staff but appears in no public
            catalogue (the "public read available" RLS policy requires one). */}
                {/* Publication is its own axis. Withholding a record must never require
            claiming the animal was adopted or fostered. */}
                <div className="mt-4">
                  <p className="text-sm font-medium">
                    {formCopy.publication.label} · {formCopy.publication[liveState]}
                  </p>
                  {liveState === "published" && (
                    <RecordMoreActions label={formCopy.editor.moreActions}>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setConfirmUnpublish(true)}
                      >
                        {formCopy.editor.hide}
                      </Button>
                    </RecordMoreActions>
                  )}
                </div>

                <div className="mt-4 space-y-2">
                  <span className="block text-sm font-medium">{formCopy.listing.label}</span>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" {...register("adoption_eligible")} className="h-4 w-4" />
                    {formCopy.listing.adoption}
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      {...register("sponsorship_eligible")}
                      className="h-4 w-4"
                    />
                    {formCopy.listing.sponsorship}
                  </label>
                </div>
              </fieldset>

              {/* The only animal facts the public site renders. Everything outside this
          set stays internal: the database CHECK constraint refuses any other
          key, and refuses URLs, email addresses, phone numbers and angle
          brackets inside these ones, so contact details cannot leak into a
          public page through a free-text box. */}
              <details
                // Opened from the save path when validation fails, so the failing control is visible.
                ref={profileDetailsRef}
                className="space-y-4 rounded-lg border border-[var(--color-border)] p-4"
              >
                <summary className="px-1 text-sm font-semibold">{formCopy.profile.heading}</summary>
                <p className="text-xs text-[var(--color-text-muted)]">{formCopy.profile.intro}</p>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-sm font-medium" htmlFor="profile-code">
                      {formCopy.profile.code}
                    </label>
                    <input
                      id="profile-code"
                      className={field}
                      value={profileFields.code}
                      onChange={(e) => setProfileField("code", e.target.value)}
                      placeholder={formCopy.profile.codePlaceholder}
                      aria-invalid={Boolean(profileFieldErrors.code)}
                      aria-describedby={profileFieldErrors.code ? "profile-code-error" : undefined}
                    />
                    {profileFieldError("code")}
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium" htmlFor="profile-neutered">
                      {formCopy.profile.neutered}
                    </label>
                    <select
                      id="profile-neutered"
                      className={selectField}
                      value={profileFields.neutered}
                      onChange={(e) => setProfileField("neutered", e.target.value)}
                    >
                      <option value="" style={optionStyle}>
                        {formCopy.profile.notRecorded}
                      </option>
                      <option value="yes" style={optionStyle}>
                        {formCopy.profile.neuteredYes}
                      </option>
                      <option value="no" style={optionStyle}>
                        {formCopy.profile.neuteredNo}
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium" htmlFor="profile-suitability">
                      {formCopy.profile.suitability}
                    </label>
                    <select
                      id="profile-suitability"
                      className={selectField}
                      value={profileFields.suitability}
                      onChange={(e) => setProfileField("suitability", e.target.value)}
                    >
                      <option value="" style={optionStyle}>
                        {formCopy.profile.notRecorded}
                      </option>
                      <option value="newbie" style={optionStyle}>
                        {formCopy.profile.suitabilityNewbie}
                      </option>
                      <option value="experienced" style={optionStyle}>
                        {formCopy.profile.suitabilityExperienced}
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium" htmlFor="profile-record-date">
                      {formCopy.profile.recordDate}
                    </label>
                    <input
                      id="profile-record-date"
                      type="date"
                      className={field}
                      value={profileFields.recordDate}
                      onChange={(e) => setProfileField("recordDate", e.target.value)}
                      aria-invalid={Boolean(profileFieldErrors.recordDate)}
                      aria-describedby={
                        profileFieldErrors.recordDate ? "profile-record-date-error" : undefined
                      }
                    />
                    {profileFieldError("recordDate")}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium" htmlFor="profile-personality">
                    {formCopy.profile.personality}
                  </label>
                  <textarea
                    id="profile-personality"
                    rows={3}
                    className={field}
                    value={profileFields.personality}
                    onChange={(e) => setProfileField("personality", e.target.value)}
                    aria-invalid={Boolean(profileFieldErrors.personality)}
                    aria-describedby={
                      profileFieldErrors.personality ? "profile-personality-error" : undefined
                    }
                  />
                  {profileFieldError("personality")}
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium" htmlFor="profile-health">
                    {formCopy.profile.health}
                  </label>
                  <textarea
                    id="profile-health"
                    rows={3}
                    className={field}
                    value={profileFields.health}
                    onChange={(e) => setProfileField("health", e.target.value)}
                    aria-invalid={Boolean(profileFieldErrors.health)}
                    aria-describedby={
                      profileFieldErrors.health ? "profile-health-error" : undefined
                    }
                  />
                  {profileFieldError("health")}
                  {/* Simplifying the public page must not drop what an applicant needs
              to know before applying. */}
                  <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                    {formCopy.profile.healthHint}
                  </p>
                </div>
                {watch("sponsorship_eligible") ? (
                  <div className="grid gap-3 md:grid-cols-2">
                    <div>
                      <label
                        className="mb-1 block text-sm font-medium"
                        htmlFor="profile-sponsor-use"
                      >
                        {formCopy.profile.sponsorUse}
                      </label>
                      <textarea
                        id="profile-sponsor-use"
                        rows={3}
                        className={field}
                        value={profileFields.sponsorUse}
                        onChange={(event) => setProfileField("sponsorUse", event.target.value)}
                        aria-invalid={Boolean(profileFieldErrors.sponsorUse)}
                        aria-describedby={
                          profileFieldErrors.sponsorUse ? "profile-sponsor-use-error" : undefined
                        }
                      />
                      {profileFieldError("sponsorUse")}
                    </div>
                    <div>
                      <label
                        className="mb-1 block text-sm font-medium"
                        htmlFor="profile-recent-progress"
                      >
                        {formCopy.profile.recentProgress}
                      </label>
                      <textarea
                        id="profile-recent-progress"
                        rows={3}
                        className={field}
                        value={profileFields.recentProgress}
                        onChange={(event) => setProfileField("recentProgress", event.target.value)}
                        aria-invalid={Boolean(profileFieldErrors.recentProgress)}
                        aria-describedby={
                          profileFieldErrors.recentProgress
                            ? "profile-recent-progress-error"
                            : undefined
                        }
                      />
                      {profileFieldError("recentProgress")}
                    </div>
                  </div>
                ) : null}
                <div>
                  <label className="mb-1 block text-sm font-medium" htmlFor="profile-story">
                    {formCopy.profile.story}
                  </label>
                  <textarea
                    id="profile-story"
                    rows={6}
                    className={field}
                    value={profileFields.story}
                    onChange={(e) => setProfileField("story", e.target.value)}
                    aria-invalid={Boolean(profileFieldErrors.story)}
                    aria-describedby={profileFieldErrors.story ? "profile-story-error" : undefined}
                  />
                  {profileFieldError("story")}
                </div>
              </details>

              {/* A new animal has no record to attach photos to until its first save, which opens
                the editor; say so instead of offering pickers here. */}
              {!existing ? (
                <section
                  aria-labelledby="animal-photos-heading"
                  className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-offset)] p-4"
                >
                  <h3 id="animal-photos-heading" className="text-sm font-semibold">
                    {formCopy.upload.photosHeading}
                  </h3>
                  <p className="mt-1 text-sm text-[var(--color-text-muted)]">
                    {formCopy.upload.afterFirstSave}
                  </p>
                </section>
              ) : (
                <>
                  <div className="rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-surface-offset)] p-3">
                    <label
                      htmlFor="animal-photo"
                      className="flex items-center gap-2 text-sm font-medium text-[var(--color-panel)]"
                    >
                      <ImagePlus className="h-4 w-4 text-[var(--color-primary)]" aria-hidden />
                      {formCopy.upload.mainPhotoLabel}
                    </label>
                    <p
                      id="animal-photo-hint"
                      className="mb-2 mt-1 text-xs text-[var(--color-text-muted)]"
                    >
                      {formCopy.upload.mainPhotoHint} {formCopy.upload.formats}
                    </p>
                    <input
                      id="animal-photo"
                      type="file"
                      aria-describedby="animal-photo-hint"
                      accept={ANIMAL_IMAGE_MIME_TYPES.join(",")}
                      onChange={(e) => {
                        const file = e.currentTarget.files?.[0];
                        e.currentTarget.value = "";
                        if (!file) return;
                        const issue = animalPhotoFileIssue(file);
                        setMainPhotoError(issue ? `${file.name} · ${formCopy.upload[issue]}` : "");
                        if (!issue) setImageFile(file);
                      }}
                      className={animalPhotoInputClass}
                    />
                    {mainPhotoError && (
                      <p role="alert" className="text-sm text-[var(--color-error)]">
                        {mainPhotoError}
                      </p>
                    )}
                    {imageFile || savedMainFile || savedImage || savedDraftImage ? (
                      <div className="mt-3 space-y-2">
                        <AnimalPhotoPreview
                          file={imageFile ?? savedMainFile}
                          url={savedDraftImage ? photoUrls[savedDraftImage] : savedImage}
                          alt={copy.form.imageAlt}
                          focalX={mainFocal.x}
                          focalY={mainFocal.y}
                          editable
                          onFocalChange={(focal) => {
                            setMainFocal(focal);
                            markDirty();
                          }}
                          className="w-full max-w-sm"
                        />
                        <p className="text-xs text-[var(--color-text-muted)]">
                          {formCopy.upload.cropHint}
                        </p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {(
                            [
                              ["x", formCopy.upload.cropX],
                              ["y", formCopy.upload.cropY],
                            ] as const
                          ).map(([axis, label]) => (
                            <label key={axis} className="text-xs font-semibold">
                              {label}
                              <input
                                type="range"
                                min={0}
                                max={100}
                                step={1}
                                value={mainFocal[axis]}
                                onChange={(event) => {
                                  setMainFocal((current) => ({
                                    ...current,
                                    [axis]: clampAnimalFocal(Number(event.target.value)),
                                  }));
                                  markDirty();
                                }}
                                className="mt-1 w-full"
                              />
                            </label>
                          ))}
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setMainFocal({ x: 50, y: 50 });
                            markDirty();
                          }}
                        >
                          {formCopy.upload.cropReset}
                        </Button>
                      </div>
                    ) : null}
                    {savedDraftImage &&
                      !imageFile &&
                      !savedMainFile &&
                      !photoUrls[savedDraftImage] && (
                        <p className="text-sm">{formCopy.upload.savedPrivate}</p>
                      )}
                    {imageFile && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setImageFile(null);
                          setMainPhotoError("");
                          markDirty();
                        }}
                      >
                        {formCopy.upload.cancel}
                      </Button>
                    )}
                    {imageFile || gallery.some((item) => item.file) ? (
                      <UploadCheckNotice
                        existing={existing}
                        animalId={animalId}
                        imageFileName={imageFile?.name ?? null}
                        galleryFiles={gallery.flatMap((item) =>
                          item.file ? [{ id: item.id, name: item.file.name }] : [],
                        )}
                      />
                    ) : null}
                  </div>
                  <AnimalGalleryEditor
                    items={gallery}
                    photoUrls={photoUrls}
                    onChange={(items) => {
                      setGallery(items);
                      markDirty();
                    }}
                  />
                </>
              )}
            </fieldset>
          </form>
          {versions.length > 0 && (
            <section className="rounded-lg border p-3">
              <h2 className="font-bold">{formCopy.versions.heading}</h2>
              {versions.map((version) => (
                <button
                  key={version.id}
                  type="button"
                  className="mr-2 mt-2 rounded border px-3 py-2 text-sm disabled:opacity-60"
                  disabled={copyingVersion || saving || publishing || !!reconciliation}
                  onClick={() => setConfirmRestore(version)}
                >
                  {formCopy.editor.restoreVersion(version.revision)}
                </button>
              ))}
            </section>
          )}

          {reconciliation && (
            <section aria-label={formCopy.editor.conflict} className="space-y-3 rounded border p-4">
              <h2>{formCopy.editor.conflict}</h2>
              {reconciliation.conflicts.map((c) => (
                <fieldset className="space-y-2" key={c.key}>
                  <legend>{conflictLabel(c.key)}</legend>
                  {(
                    [
                      ["local", c.local],
                      ["remote", c.remote],
                    ] as const
                  ).map(([side, value]) => (
                    <Button
                      type="button"
                      key={side}
                      variant="outline"
                      className="mr-2 h-auto max-w-full whitespace-normal break-words"
                      onClick={() => resolveField(c, value)}
                    >
                      {formCopy.editor[side]} · {conflictValue(c.key, value)}
                    </Button>
                  ))}
                </fieldset>
              ))}
            </section>
          )}
          {framingTarget && (
            <section id="animal-photo-framing" tabIndex={-1}>
              <AnimalPhotoFramingPanel
                key={`${framingTarget.id}:${framingTarget.source}`}
                target={framingTarget}
                initiallyOpen={requestedPanel === "animal-photo-framing"}
              />
            </section>
          )}
          {preview && <SavedVersionPreview body={preview.body} revision={preview.revision} />}
        </div>
        <aside
          aria-label={formCopy.editor.publishingPanel}
          className="space-y-4 xl:sticky xl:top-4 xl:self-start"
        >
          {draftLoad === "ready" && (
            <section
              id="animal-publish-readiness"
              tabIndex={-1}
              aria-label={attention.readiness}
              className="space-y-2 rounded-lg border border-[var(--color-border)] p-4 text-sm"
            >
              <h2 className="font-semibold">{attention.readiness}</h2>
              <ul className="space-y-2">
                <li>{dirty || !draftRevision ? attention.saveFirst : attention.saved}</li>
                <li>
                  {photoReady ? (
                    attention.photoReady
                  ) : existing ? (
                    <a href="#animal-photo" className="underline">
                      {attention.reasons.photo}
                    </a>
                  ) : (
                    attention.reasons.photo
                  )}
                </li>
                <li>
                  {profileReady ? (
                    attention.profileReady
                  ) : (
                    <a href="#animal-description" className="underline">
                      {attention.reasons.profile}
                    </a>
                  )}
                </li>
                {!published && (
                  <li>{preview ? attention.previewReady : attention.previewNeeded}</li>
                )}
                {blockedReview && (
                  <li>
                    {attention.reviewRequired}{" "}
                    <a href="#animal-editorial-review" className="underline">
                      {attention.reviewAction}
                    </a>
                  </li>
                )}
              </ul>
            </section>
          )}
          {draftRevision > 0 && (
            <div id="animal-publish-panel" tabIndex={-1} className="outline-none">
              <PublishBar
                request={evidence}
                onRequestChange={setEvidence}
                blocked={!!blockedReview}
                noticeText={
                  blockedReview
                    ? formCopy.editor[
                        blockedReview.classification === "demo" ? "demo" : "needsReview"
                      ]
                    : undefined
                }
                disabled={dirty || saving || copyingVersion || !!reconciliation}
                pending={publishing}
                stale={publishStale}
                mediaPending={publishMediaPending}
                published={published && !dirty}
                publishedLinks={publicLinks}
                previewed={preview !== null}
                onPreview={previewDraft}
                onPublish={publishWithReview}
                onMarkUnpublishable={blockedReview ? undefined : markUnpublishable}
                errorText={publishError ?? undefined}
                warnings={photoReady ? [] : [formCopy.publish.noPhotoWarning]}
              />
            </div>
          )}
          {blockedReview && (
            <div id="animal-editorial-review">
              <ContentReviewPanel
                key={draftRevision}
                kind="animal"
                id={animalId}
                revision={String(draftRevision)}
                disabled={dirty || saving || publishing}
                savedClassification={blockedReview.classification}
                savedEvidence={blockedReview.evidence}
                onRecorded={(recorded) => {
                  setReview(recorded);
                  if (recorded.classification === "approved")
                    setNotice(reviewMessages.panel.recorded);
                }}
              />
            </div>
          )}
          <div className="fixed inset-x-0 bottom-0 z-30 flex flex-wrap gap-x-3 gap-y-1 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] xl:static xl:inset-auto xl:z-auto xl:px-0 xl:py-2 xl:pb-2">
            {/* Save and publish results show here, beside the button that was pressed, instead of
              below the fold. Always mounted, so a polite announcement fires when the text arrives. */}
            {message?.tone === "error" && (
              <p role="alert" className="w-full text-sm font-medium text-[var(--color-error)]">
                {message.text}
              </p>
            )}
            {message?.tone === "warning" && (
              <p role="alert" className="w-full text-sm font-medium text-[var(--color-warning)]">
                {message.text}
              </p>
            )}
            <p role="status" className="w-full text-sm font-medium text-[var(--color-success)]">
              {saving ? uploadStatus : message?.tone === "status" ? message.text : ""}
            </p>
            <p id="animal-save-hint" className="w-full text-sm text-[var(--color-text-muted)]">
              {formCopy.editor.saveHint}
            </p>
            {draftRevision > 0 && (
              <button
                type="button"
                onClick={goToPublishPanel}
                className="xl:hidden px-4 py-2.5 border border-[var(--color-border)] rounded-lg text-sm font-medium hover:bg-[var(--color-surface-offset)] transition-colors"
              >
                {formCopy.publish.heading}
              </button>
            )}
            <button
              aria-describedby="animal-save-hint"
              type="submit"
              form="animal-editor"
              disabled={
                saving ||
                publishing ||
                copyingVersion ||
                !!reconciliation ||
                (draftRevision > 0 && !dirty)
              }
              className="px-6 py-2.5 bg-[var(--color-primary)] text-[var(--color-primary-foreground)] rounded-lg font-medium hover:bg-[var(--color-primary-hover)] transition-colors disabled:opacity-60"
            >
              {saving ? copy.common.saving : formCopy.editor.save}
            </button>
            <button
              type="button"
              disabled={saving || publishing || copyingVersion}
              onClick={() =>
                navigate({
                  to: "/admin",
                  search: { ...returnSearch, section: section ?? existing?.type ?? "cat" },
                })
              }
              className="px-6 py-2.5 border border-[var(--color-border)] rounded-lg text-sm hover:bg-[var(--color-surface-offset)]"
            >
              {copy.common.cancel}
            </button>
          </div>
        </aside>
      </div>
    </>
  );
}

/**
 * The saved version of a draft as the public site would show it, from the body the preview
 * request returned. Ages come from the same canonical Hong Kong calculation as the public
 * projection (a recorded birthday wins, future dates show as unknown, manual ages fall back), and
 * public-profile facts use the public labels and localized values rather than raw JSON. The clock
 * is injectable so a preview test does not rot on a calendar date.
 */
export function SavedVersionPreview({
  body,
  revision,
  now = () => new Date(),
}: {
  body: Record<string, unknown>;
  revision: number;
  now?: () => Date;
}) {
  const { language } = useAdminLanguage();
  const formCopy = useAdminCopy(animalFormCopy);
  const text = (key: string) => String(body[key] ?? "");
  const englishText = (key: string) => (typeof body[key] === "string" ? String(body[key]) : null);
  const localized = (key: string) => localizedText(text(key), englishText(`${key}_en`), language);
  const presentation = publicDraftPresentation(body, now);
  return (
    <article
      aria-label={formCopy.publish.previewLabel}
      className="space-y-3 rounded-lg bg-[var(--color-surface)] p-4"
    >
      <p>{formCopy.publish.savedVersion(revision)}</p>
      <h3 className="text-2xl font-bold">{localized("name")}</h3>
      {typeof body.preview_image_url === "string" && (
        <img
          src={body.preview_image_url}
          alt={localized("name")}
          className="w-full max-h-96 rounded-lg object-contain"
        />
      )}
      <p>{language === "en" ? presentation.age.en : presentation.age.zh}</p>
      <p className="whitespace-pre-wrap">{localized("description")}</p>
      <p className="whitespace-pre-wrap">{localized("notes")}</p>
      {presentation.profile.map((line) => (
        <p key={line.key}>
          {formCopy.publish.profileLine(
            language === "en" ? line.label.en : line.label.zh,
            language === "en" ? line.value.en : line.value.zh,
          )}
        </p>
      ))}
      {Array.isArray(body.gallery) && (
        <div className="grid grid-cols-2 gap-3">
          {body.gallery.map((item: Record<string, unknown>) => {
            if (typeof item.preview_url !== "string") return null;
            const alt = localizedText(
              String(item.alt_zh ?? ""),
              typeof item.alt_en === "string" ? item.alt_en : null,
              language,
            );
            return (
              <figure key={String(item.id)}>
                <img src={item.preview_url} alt={alt} className="w-full rounded-lg" />
                <figcaption>
                  {alt}
                  {item.review_status !== "approved" ? formCopy.publish.notApprovedSuffix : ""}
                </figcaption>
              </figure>
            );
          })}
        </div>
      )}
    </article>
  );
}

/** Names the animal and the files before they are uploaded, so staff can check them first. */
export function UploadCheckNotice({
  existing,
  animalId,
  imageFileName,
  galleryFiles,
}: {
  existing?: Animal;
  animalId: string;
  imageFileName: string | null;
  galleryFiles: Array<{ id: string; name: string }>;
}) {
  const { language } = useAdminLanguage();
  const formCopy = useAdminCopy(animalFormCopy);
  return (
    <div
      role="status"
      className="mt-3 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-sm"
    >
      <p className="font-semibold">{formCopy.upload.checkHeading}</p>
      <p>
        {existing?.public_profile?.code ? `#${existing.public_profile.code} · ` : ""}
        {existing
          ? localizedText(existing.name, existing.name_en, language)
          : formCopy.upload.newAnimalDraft}{" "}
        · ID {animalId}
      </p>
      <ul className="mt-2 list-inside list-disc break-all">
        {imageFileName ? <li>{formCopy.upload.mainPhoto(imageFileName)}</li> : null}
        {galleryFiles.map((file) => (
          <li key={file.id}>{formCopy.upload.galleryPhoto(file.name)}</li>
        ))}
      </ul>
      <p className="mt-2 text-[var(--color-text-muted)]">{formCopy.upload.hint}</p>
    </div>
  );
}
