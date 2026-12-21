import { Button } from "@/components/ui/button";
import { ContentReviewPanel } from "./ContentReview";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Archive, ArrowLeft, Plus, RefreshCw, Save, Send } from "lucide-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type {
  AnimalStoryType,
  ContentLinkRelationship,
  ContentLinkType,
  ContentDetail,
  ContentStatus,
  ContentType,
  NotificationDraftStatus,
  PublishValidationIssue,
  RescuePublicStatus,
  SocialCopyStatus,
  StoryUpdateKind,
  StoryUpdateVisibility,
} from "../../../lib/content/types";
import { fetchAdminJson, getAdminAccessToken } from "../../../lib/admin/http";
import { adminErrorMessage } from "../../../lib/admin/session";
import type { AdminLanguage } from "../../../lib/admin/language";
import { contentServerMessage } from "../../../lib/content/serverMessages";
import { getSupabaseClient } from "../../../lib/supabase";
import { useAdminLanguage } from "../adminI18n";
import { pickAdminCopy, useAdminCopy } from "../i18n/copy";
import { uploadContentMediaImage } from "./contentMediaUpload";
import { StatusPill, type StatusTone } from "../StatusBadge";
import {
  canSetMediaAsCover,
  CONTENT_SOURCE_FIELD_ID,
  contentStatusTone,
  formatContentTypeLabel,
  formatIsoForDatetimeLocal,
  parseDatetimeLocalToIso,
} from "./contentAdminLogic";
import {
  CONTENT_CHILD_TEXT_MAX,
  CONTENT_SLUG_INPUT_PATTERN,
  CONTENT_SUMMARY_MAX,
  CONTENT_TEXT_MAX,
  CONTENT_TITLE_MAX,
} from "../../../lib/content/limits";
import { contentApiErrorLines } from "./contentApiErrors";
import { contentCommonCopy } from "./contentCommonCopy";
import {
  ContentAdminError,
  contentFailure,
  contentLifecycleErrorMessage,
  isContentConflict,
  isUploadSessionExpired,
} from "./contentErrors";
import { editorCopy } from "./editorCopy";
import { reviewCopy } from "./reviewCopy";
import {
  createEditorState,
  editorTransition,
  canPublish,
  createEditorOperationGate,
  canAcceptEditorReload,
} from "./editorState";
import { CONTENT_CONFLICT_DATETIME_FIELDS, contentConflictChanges } from "./contentConflict";
import { isKnownPublishIssueField, publishIssueAnchor } from "./contentPublishIssues";
import { DirtyPanelContext, useEditorForm } from "./useEditorForm";
import {
  applyOwnSave,
  createEditorVersions,
  expectedVersionFor,
  lifecycleExpectedVersion,
  markPanelClean,
  markPanelDirty,
  observeServerVersion,
  savedVersionFrom,
} from "./editorVersions";
import { ContentRevisionPanel } from "./ContentRevisionPanel";
import { ContentTimeline } from "./ContentTimeline";
import {
  ContentMediaEditor,
  type ContentMediaEditValues,
  type StoryUpdateEditValues,
} from "./ContentChildEditor";
import { LinkedRecordPicker } from "./LinkedRecordPicker";
import { NotificationDraftPanel } from "./NotificationDraftPanel";
import { SocialCopyPanel, type SocialCopyPatch } from "./SocialCopyPanel";
import { useBreadcrumbRecordName } from "../adminBreadcrumbRecord";
import {
  advanceRecordListSelection,
  readRecordListReturn,
  recordLinkFromList,
  recordListHref,
} from "../../../lib/admin/recordListContext";
import { DestinationHeading } from "../DestinationHeading";
import { LoadFailure } from "../LoadFailure";
import { ConfirmActionDialog } from "../ConfirmActionDialog";
import { FocusCompletion } from "../FocusCompletion";
import { RecordMoreActions } from "../RecordMoreActions";
import { useLeaveConfirm } from "../useLeaveConfirm";

import {
  contentBacklogHrefs,
  contentSearchQuery,
  isContentTimingReview,
  timingReviewTargets,
  type ContentListSearch,
} from "./contentListSearch";
import { timingReviewCopy } from "./timingReviewCopy";
import { ContentPublicPreview } from "./ContentPublicPreview";
import { ContentScheduleForm } from "./ContentScheduleForm";

type ContentEditorProps = {
  contentId: string;
  focusSource?: boolean;
  reviewTarget?: string;
  returnSearch?: ContentListSearch;
  recordListActorId?: string | null;
  initialContent?: ContentDetail;
};

type ContentDetailResponse = {
  content: ContentDetail & { mediaPending?: number };
};

type ContentChildEdit =
  | { section: "updates"; id: string; values: StoryUpdateEditValues }
  | { section: "media"; id: string; values: ContentMediaEditValues };

const toneMap: Record<ReturnType<typeof contentStatusTone>, StatusTone> = {
  success: "success",
  warning: "warning",
  muted: "neutral",
};

export type AdopterDraftNotice = {
  created: number;
  warning: string | null;
};

/**
 * The notice to show after a story update is saved. The server sends a zh-HK warning when it
 * could not create the drafts; it is written in `language` when it is one of the known messages
 * and shown as it came otherwise. zh-HK when no language is given.
 */
export function formatAdopterDraftNotice(
  drafts: AdopterDraftNotice | null | undefined,
  language: AdminLanguage = "zh",
): string | null {
  if (!drafts) return null;
  if (drafts.warning) return contentServerMessage(drafts.warning, language);
  if (drafts.created === 0) return null;
  return pickAdminCopy(editorCopy, language).draftNotice.created(drafts.created);
}

export function StoryUpdateDraftNotice({ notice }: { notice: string | null }) {
  if (!notice) return null;
  return (
    <p
      role="status"
      className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3 text-sm"
    >
      {notice}
    </p>
  );
}

const DIRTY_KEY_TO_PANEL = {
  content: "basic",
  profile: "storyWall",
  link: "related",
  update: "storyUpdates",
  media: "media",
  sourceReview: "sourceReview",
  social: "social",
} as const;

export type DirtyPanelName = keyof (typeof editorCopy)["zh"]["dirtyBanner"]["panels"];

/**
 * The named panels to list in the unsaved banner, or none when any dirty panel has no Hazel
 * label (the banner then keeps the generic Wave 1a line rather than listing only some panels).
 */
export function dirtyPanelNames(dirty: Record<string, boolean>): DirtyPanelName[] {
  const dirtyKeys = new Set(
    Object.keys(dirty)
      .filter((key) => dirty[key])
      .map((key) => {
        if (key.startsWith("updateEdit:")) return "update";
        if (key.startsWith("mediaEdit:")) return "media";
        return key;
      }),
  );
  if (Array.from(dirtyKeys).some((key) => !Object.hasOwn(DIRTY_KEY_TO_PANEL, key))) return [];
  return (Object.keys(DIRTY_KEY_TO_PANEL) as Array<keyof typeof DIRTY_KEY_TO_PANEL>)
    .filter((key) => dirtyKeys.has(key))
    .map((key) => DIRTY_KEY_TO_PANEL[key]);
}

export function DirtyPanelBanner({ dirty }: { dirty: Record<string, boolean> }) {
  const copy = useAdminCopy(editorCopy).dirtyBanner;
  const panels = dirtyPanelNames(dirty);
  if (panels.length === 0) return null;
  return (
    <p role="status">
      {copy.lead}{" "}
      {panels.map((panel, index) => (
        <span key={panel}>
          {index > 0 ? " · " : ""}
          <a href={`#content-panel-${panel}`} className="font-semibold underline">
            {copy.panels[panel]}
          </a>
        </span>
      ))}
    </p>
  );
}

export function ContentEditor({
  contentId,
  initialContent,
  returnSearch,
  recordListActorId,
  focusSource,
  reviewTarget,
}: ContentEditorProps) {
  const copy = useAdminCopy(editorCopy);
  const reviewMessages = useAdminCopy(reviewCopy);
  const common = useAdminCopy(contentCommonCopy);
  const timing = useAdminCopy(timingReviewCopy);
  const navigate = useNavigate();
  const fromTimingQueue = isContentTimingReview(returnSearch?.quality);
  const fromDraftBacklog = returnSearch?.backlog === "draft";
  const fromBacklog = returnSearch?.backlog === "content" || fromDraftBacklog;
  const backlogLinks = contentBacklogHrefs(returnSearch ?? {});
  const isOrdinaryListOrigin = !fromBacklog && !fromTimingQueue;
  const explicitListHref =
    recordListHref("content", `/admin/content${contentSearchQuery(returnSearch ?? {})}`) ??
    "/admin/content";
  const listReturn = isOrdinaryListOrigin
    ? readRecordListReturn("content", recordListActorId, contentId, explicitListHref)
    : null;
  const nextRecordHref = listReturn?.nextId
    ? recordLinkFromList(listReturn.href, `/admin/content/${encodeURIComponent(listReturn.nextId)}`)
    : undefined;
  const listBackHref = isOrdinaryListOrigin
    ? (listReturn?.href ?? explicitListHref)
    : backlogLinks.filteredHref;
  const backLabel = fromDraftBacklog
    ? copy.backToDrafts
    : fromBacklog
      ? timing.back
      : fromTimingQueue
        ? timing.back
        : copy.back;
  const [publicPreviewOpen, setPublicPreviewOpen] = useState(
    reviewTarget === timingReviewTargets.preview,
  );
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleSaved, setScheduleSaved] = useState(false);
  const previewFocusTarget = useRef<string>(timingReviewTargets.preview);
  const { language } = useAdminLanguage();
  const queryClient = useQueryClient();
  const [editor, setEditor] = useState(() =>
    createEditorState(initialContent?.version, initialContent?.revisionId ?? undefined),
  );
  const [historyPage, setHistoryPage] = useState(1);
  const [resetKey, setResetKey] = useState(0);
  const runOperation = useRef(createEditorOperationGate()).current;
  // The version each panel saves against (BUG-67): see editorVersions.ts.
  const versions = useRef(createEditorVersions(initialContent?.version));
  const versionsContentId = useRef(contentId);
  if (versionsContentId.current !== contentId) {
    // The router keeps this editor mounted when only the id changes: another item's versions
    // say nothing about this one.
    versionsContentId.current = contentId;
    versions.current = createEditorVersions(undefined);
  }
  const expectedFor = (panel: string) => expectedVersionFor(versions.current, panel);
  /**
   * Sends one panel's save against its expected version. When it succeeds, the other dirty panels
   * that started from the same version move to the version the server returned, so their own
   * saves are not refused as a conflict this editor caused itself.
   */
  const saveAgainst = async <T,>(
    panel: string,
    request: (expectedVersion: number | undefined) => Promise<T>,
  ): Promise<T> => {
    const sent = expectedFor(panel);
    const data = await request(sent);
    versions.current = applyOwnSave(versions.current, sent, savedVersionFrom(data, sent));
    return data;
  };
  const hasDirty = Object.values(editor.dirty).some(Boolean);
  const reportDirty = useCallback((panel: string, dirty: boolean) => {
    versions.current = dirty
      ? markPanelDirty(versions.current, panel)
      : markPanelClean(versions.current, panel);
    setEditor((current) => editorTransition(current, { type: dirty ? "edit" : "saved", panel }));
  }, []);
  const reportSocialCopyDirty = useCallback(
    (dirty: boolean) => reportDirty("social", dirty),
    [reportDirty],
  );
  const reportReviewDirty = useCallback(
    (dirty: boolean) => reportDirty("sourceReview", dirty),
    [reportDirty],
  );
  const reviewDirty = Boolean(editor.dirty.sourceReview);
  const leaveDialog = useLeaveConfirm({ dirty: hasDirty, consequence: copy.leaveConfirm });
  const [reloadOpen, setReloadOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [completion, setCompletion] = useState<{
    message: string;
    nextHref?: string;
    backHref?: string;
    at: number;
  } | null>(null);
  useEffect(() => {
    if (hasDirty) setCompletion(null);
  }, [hasDirty]);

  const [validationIssues, setValidationIssues] = useState<PublishValidationIssue[]>([]);
  const [pendingPublishedMedia, setPendingPublishedMedia] = useState(0);
  const [pendingCopyId, setPendingCopyId] = useState<string | null>(null);
  const [savingCopyId, setSavingCopyId] = useState<string | null>(null);
  const [pendingDraftId, setPendingDraftId] = useState<string | null>(null);
  const [generatingUpdateId, setGeneratingUpdateId] = useState<string | null>(null);
  // What the server said about the notification drafts of the last saved update. The notice is
  // written from it when the page renders, so it follows the admin's language.
  const [updateDraftNotice, setUpdateDraftNotice] = useState<AdopterDraftNotice | null>(null);

  // TanStack Router keeps this component mounted when only the `contentId`
  // param changes, so a stale draft notice must be cleared on id change.
  useEffect(() => {
    setUpdateDraftNotice(null);
    setCompletion(null);
  }, [contentId, recordListActorId]);

  const contentQuery = useQuery({
    queryKey: ["admin-content-detail", contentId, historyPage],
    queryFn: () =>
      fetchAdminJson<ContentDetailResponse>(
        `/api/admin/content/${contentId}?historyPage=${historyPage}`,
      ),
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    initialData: initialContent && historyPage === 1 ? { content: initialContent } : undefined,
  });

  const content = contentQuery.data?.content;
  const hasContent = Boolean(content);
  useEffect(() => {
    if (
      !hasContent ||
      !reviewTarget ||
      !Object.values(timingReviewTargets).some((target) => target === reviewTarget) ||
      reviewTarget === timingReviewTargets.preview
    )
      return;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(reviewTarget);
      target?.scrollIntoView?.({ block: "center" });
      target?.focus?.({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [hasContent, reviewTarget]);
  useBreadcrumbRecordName(content?.title);
  versions.current = observeServerVersion(versions.current, content?.version);
  useEffect(() => {
    if (content)
      setEditor((current) => ({
        ...current,
        version: content.version,
        revisionId: content.revisionId ?? undefined,
      }));
  }, [content]);
  const [reloadFailed, setReloadFailed] = useState(false);
  const requestReload = async () => {
    if (hasDirty) {
      setReloadOpen(true);
      return;
    }
    await performReload();
  };
  const performReload = async () => {
    const data = await contentQuery.refetch();
    if (!canAcceptEditorReload(data) || !data.data) {
      setReloadFailed(true);
      return;
    }
    setReloadFailed(false);
    if (data.data) {
      setEditor(
        createEditorState(data.data.content.version, data.data.content.revisionId ?? undefined),
      );
      versions.current = createEditorVersions(data.data.content.version);
      setResetKey((value) => value + 1);
      setComparison(undefined);
      setValidationIssues([]);
      setUpdateDraftNotice(null);
      updateContent.reset();
      updatePublicationMetadata.reset();
      publishContent.reset();
      archiveContent.reset();
      upsertStoryProfile.reset();
      createStoryUpdate.reset();
      editChild.reset();
      createContentMedia.reset();
      createContentLink.reset();
      removeContentLink.reset();
      restoreContent.reset();
      // A stale conflict was caused by a failed save; after an explicit reload it must not keep
      // blocking Publish (audit #6).
      generateSocialCopy.reset();
      updateCopyStatus.reset();
      updateSocialCopy.reset();
    }
  };
  const [comparison, setComparison] = useState<ContentDetail>();
  const restoreContent = useMutation({
    mutationFn: (revisionId: string) =>
      fetchAdminJson(`/api/admin/content/${contentId}/revisions/${revisionId}/restore`, {
        method: "POST",
        // Archive and restore are not panel saves: send the version this editor's own saves
        // advanced the fence to, never the cached row that is behind until its refetch lands
        // (CMS-05).
        body: JSON.stringify({
          expectedVersion: lifecycleExpectedVersion(versions.current, content?.version),
        }),
      }),
    onSuccess: async () => {
      await requestReload();
      void queryClient.invalidateQueries({ queryKey: ["admin-content-revisions", contentId] });
    },
  });

  const updateContent = useMutation({
    mutationFn: (body: ContentFormState) =>
      saveAgainst("content", (expectedVersion) =>
        fetchAdminJson<ContentDetailResponse>(`/api/admin/content/${contentId}`, {
          method: "PATCH",
          body: JSON.stringify({ ...normalizeForm(body), expectedVersion }),
        }),
      ),
    onSuccess: (data) => {
      setValidationIssues([]);
      queryClient.setQueryData(["admin-content-detail", contentId, historyPage], data);
      void queryClient.invalidateQueries({ queryKey: ["admin-content-detail", contentId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-content"] });
      void queryClient.invalidateQueries({ queryKey: ["editorial-review", "content"] });
      if (fromBacklog && !(fromDraftBacklog && data.content.status === "draft")) {
        void navigate({
          to: "/admin/content",
          search: returnSearch,
        });
      }
      if (isOrdinaryListOrigin) {
        setCompletion({
          message: copy.recordSaved,
          nextHref: nextRecordHref,
          backHref: listBackHref,
          at: Date.now(),
        });
      }
    },
  });

  const updatePublicationMetadata = useMutation({
    mutationFn: (body: PublicationMetadataFormState) =>
      saveAgainst("metadata", (expectedVersion) =>
        fetchAdminJson(`/api/admin/content/${contentId}/publication-metadata`, {
          method: "PUT",
          body: JSON.stringify({
            expectedVersion,
            contentClass: body.contentClass,
            sourceReference: emptyToNull(body.sourceReference),
            contentOwner: emptyToNull(body.contentOwner),
            effectiveFrom: body.effectiveFrom ? parseDatetimeLocalToIso(body.effectiveFrom) : null,
            effectiveUntil: body.effectiveUntil
              ? parseDatetimeLocalToIso(body.effectiveUntil)
              : null,
          }),
        }),
      ),
    onSuccess: async () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-content"] });
      void queryClient.invalidateQueries({ queryKey: ["editorial-review", "content"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-content-revisions", contentId] });
      await queryClient.invalidateQueries({ queryKey: ["admin-content-detail", contentId] });
    },
  });

  const publishContent = useMutation({
    mutationFn: () =>
      publishWithValidation(
        contentId,
        lifecycleExpectedVersion(versions.current, content?.version),
        content?.revisionId,
      ),
    onSuccess: (data) => {
      setValidationIssues([]);
      setPendingPublishedMedia(data.content.mediaPending ?? 0);
      void queryClient.invalidateQueries({ queryKey: ["admin-content-detail", contentId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-content"] });
      setCompletion({
        message: copy.published,
        nextHref: fromDraftBacklog ? backlogLinks.focusHref : nextRecordHref,
        backHref: fromDraftBacklog ? backlogLinks.filteredHref : listBackHref,
        at: Date.now(),
      });
    },
    onError: (error) => {
      if (error instanceof PublishValidationError) setValidationIssues(error.issues);
    },
  });

  const archiveContent = useMutation({
    mutationFn: () =>
      fetchAdminJson<ContentDetailResponse>(`/api/admin/content/${contentId}/archive`, {
        method: "POST",
        body: JSON.stringify({
          expectedVersion: lifecycleExpectedVersion(versions.current, content?.version),
        }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-content-detail", contentId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-content"] });
      void queryClient.invalidateQueries({ queryKey: ["editorial-review", "content"] });
    },
  });

  const upsertStoryProfile = useMutation({
    mutationFn: (body: StoryProfileFormState) =>
      saveAgainst("profile", (expectedVersion) =>
        fetchAdminJson<ContentDetailResponse>(`/api/admin/content/${contentId}/story-profile`, {
          method: "PUT",
          body: JSON.stringify({ ...normalizeStoryProfileForm(body), expectedVersion }),
        }),
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(["admin-content-detail", contentId, historyPage], data);
      void queryClient.invalidateQueries({ queryKey: ["admin-content-detail", contentId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-content"] });
    },
  });

  const createStoryUpdate = useMutation({
    mutationFn: (body: StoryUpdateFormState) =>
      saveAgainst("update", (expectedVersion) =>
        fetchAdminJson<{ id: string; notificationDrafts?: AdopterDraftNotice }>(
          `/api/admin/content/${contentId}/updates`,
          {
            method: "POST",
            body: JSON.stringify({ ...normalizeStoryUpdateForm(body), expectedVersion }),
          },
        ),
      ),
    onSuccess: (result) => {
      setUpdateDraftNotice(result.notificationDrafts ?? null);
      void queryClient.invalidateQueries({ queryKey: ["admin-content-detail", contentId] });
    },
  });

  const createContentMedia = useMutation({
    mutationFn: (body: ContentMediaFormState) =>
      saveAgainst("media", (expectedVersion) =>
        createContentMediaWithUpload(contentId, body, expectedVersion),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-content-detail", contentId] });
      void queryClient.invalidateQueries({ queryKey: ["admin-content"] });
    },
  });

  const editChild = useMutation({
    mutationFn: ({ section, id, values }: ContentChildEdit) => {
      const isUpdate = section === "updates";
      const panel = `${isUpdate ? "updateEdit" : "mediaEdit"}:${id}`;
      return saveAgainst(panel, (expectedVersion) =>
        fetchAdminJson<{ version: number }>(`/api/admin/content/${contentId}/${section}`, {
          method: "PATCH",
          body: JSON.stringify({
            [isUpdate ? "updateId" : "mediaId"]: id,
            ...values,
            expectedVersion,
          }),
        }),
      );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-content-detail", contentId] }),
        queryClient.invalidateQueries({ queryKey: ["admin-content-revisions", contentId] }),
        queryClient.invalidateQueries({ queryKey: ["admin-content"] }),
      ]);
    },
  });

  const createContentLink = useMutation({
    mutationFn: (body: ContentLinkFormState) =>
      saveAgainst("link", (expectedVersion) =>
        fetchAdminJson<{ id: string }>(`/api/admin/content/${contentId}/links`, {
          method: "POST",
          body: JSON.stringify({ ...body, expectedVersion }),
        }),
      ),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["admin-content-detail", contentId] }),
  });

  const removeContentLink = useMutation({
    mutationFn: (linkId: string) =>
      saveAgainst(`removeLink:${linkId}`, (expectedVersion) =>
        fetchAdminJson<{ version: number }>(`/api/admin/content/${contentId}/links`, {
          method: "DELETE",
          body: JSON.stringify({ linkId, expectedVersion }),
        }),
      ),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-content-detail", contentId] }),
        queryClient.invalidateQueries({ queryKey: ["admin-content-revisions", contentId] }),
        queryClient.invalidateQueries({ queryKey: ["admin-content"] }),
      ]);
    },
  });

  const generateSocialCopy = useMutation({
    mutationFn: () =>
      fetchAdminJson<{ count: number }>(`/api/admin/content/${contentId}/social-copy`, {
        method: "POST",
        body: JSON.stringify({}),
      }),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["admin-content-detail", contentId] }),
  });

  const updateCopyStatus = useMutation({
    mutationFn: ({ copyId, status }: { copyId: string; status: SocialCopyStatus }) =>
      fetchAdminJson<{ ok: true }>(`/api/admin/content/social-copy/${copyId}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }),
    onMutate: ({ copyId }) => setPendingCopyId(copyId),
    onSettled: () => setPendingCopyId(null),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["admin-content-detail", contentId] }),
  });

  const updateSocialCopy = useMutation({
    mutationFn: ({ copyId, patch }: { copyId: string; patch: SocialCopyPatch }) =>
      fetchAdminJson<{ ok: true }>(`/api/admin/content/social-copy/${copyId}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    onMutate: ({ copyId }) => setSavingCopyId(copyId),
    onSettled: () => setSavingCopyId(null),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["admin-content-detail", contentId] }),
  });

  const generateNotificationDrafts = useMutation({
    mutationFn: (updateId: string) =>
      fetchAdminJson<{ count: number }>(
        `/api/admin/content/updates/${updateId}/notification-drafts`,
        {
          method: "POST",
          body: JSON.stringify({}),
        },
      ),
    onMutate: (updateId) => setGeneratingUpdateId(updateId),
    onSettled: () => setGeneratingUpdateId(null),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["admin-content-detail", contentId] }),
  });

  const updateDraftStatus = useMutation({
    mutationFn: ({ draftId, status }: { draftId: string; status: NotificationDraftStatus }) =>
      fetchAdminJson<{ ok: true }>(`/api/admin/content/notification-drafts/${draftId}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }),
    onMutate: ({ draftId }) => setPendingDraftId(draftId),
    onSettled: () => setPendingDraftId(null),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["admin-content-detail", contentId] }),
  });

  const editorActionPending =
    restoreContent.isPending ||
    updatePublicationMetadata.isPending ||
    updateContent.isPending ||
    publishContent.isPending ||
    archiveContent.isPending ||
    upsertStoryProfile.isPending ||
    createStoryUpdate.isPending ||
    createContentMedia.isPending ||
    editChild.isPending ||
    createContentLink.isPending ||
    removeContentLink.isPending ||
    generateSocialCopy.isPending ||
    updateCopyStatus.isPending ||
    updateSocialCopy.isPending ||
    generateNotificationDrafts.isPending ||
    updateDraftStatus.isPending;

  const conflict = [
    updateContent.error,
    updatePublicationMetadata.error,
    publishContent.error,
    archiveContent.error,
    upsertStoryProfile.error,
    createStoryUpdate.error,
    createContentMedia.error,
    editChild.error,
    createContentLink.error,
    removeContentLink.error,
    restoreContent.error,
  ].some(isContentConflict);
  const publishAllowed = canPublish({ ...editor, pending: editorActionPending, conflict });
  const timingActionsDisabled = hasDirty || editorActionPending || content?.status === "archived";
  if (contentQuery.isLoading) {
    return (
      <div className="space-y-3 p-6">
        <DestinationHeading id="content" />
        <p className="text-sm text-[var(--color-text-muted)]">{copy.loading}</p>
      </div>
    );
  }

  if (!content) {
    return (
      <div className="space-y-3 p-6">
        <Link
          to="/admin/content"
          search={returnSearch}
          className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--color-primary)]"
        >
          <ArrowLeft className="h-4 w-4" />
          {backLabel}
        </Link>
        <DestinationHeading id="content" />
        {contentQuery.error ? (
          // A failed read is not a missing item: say which it was, and offer the retry.
          <LoadFailure error={contentQuery.error} onRetry={() => void contentQuery.refetch()} />
        ) : (
          <p className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-sm text-[var(--color-text-muted)]">
            {copy.notFound}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      {leaveDialog}
      <ContentPublicPreview
        content={content}
        open={publicPreviewOpen}
        onOpenChange={(open) => {
          if (!open && updatePublicationMetadata.isPending) return;
          setPublicPreviewOpen(open);
          if (!open) setScheduleOpen(false);
        }}
        restoreFocus={() =>
          window.requestAnimationFrame(() => {
            document.getElementById(previewFocusTarget.current)?.focus();
            previewFocusTarget.current = timingReviewTargets.preview;
          })
        }
        actions={
          fromTimingQueue ? (
            <>
              <Button
                variant="outline"
                type="button"
                onClick={() => {
                  previewFocusTarget.current = timingReviewTargets.update;
                  setScheduleOpen(false);
                  setPublicPreviewOpen(false);
                  window.requestAnimationFrame(() =>
                    document
                      .getElementById(timingReviewTargets.update)
                      ?.scrollIntoView?.({ block: "center" }),
                  );
                }}
              >
                {timing.update}
              </Button>
              <Button
                id="content-review-reschedule"
                variant="outline"
                type="button"
                disabled={timingActionsDisabled || scheduleOpen}
                onClick={() => {
                  setScheduleSaved(false);
                  setScheduleOpen(true);
                  window.requestAnimationFrame(() =>
                    document.getElementById("content-review-schedule-start")?.focus(),
                  );
                }}
              >
                {timing.reschedule}
              </Button>
              <Button
                id="content-review-archive"
                variant="outline"
                type="button"
                disabled={timingActionsDisabled}
                onClick={() => setArchiveOpen(true)}
              >
                {timing.archive}
              </Button>
            </>
          ) : undefined
        }
        schedule={
          scheduleOpen && (
            <ContentScheduleForm
              content={content}
              onCancel={() => {
                setScheduleOpen(false);
                window.requestAnimationFrame(() =>
                  document.getElementById("content-review-reschedule")?.focus(),
                );
              }}
              onSave={async (dates) => {
                await runOperation("metadata", () =>
                  updatePublicationMetadata.mutateAsync({
                    ...dates,
                    contentClass: content.contentClass ?? "unreviewed",
                    sourceReference: content.sourceReference ?? "",
                    contentOwner: content.contentOwner ?? "",
                  }),
                );
                setScheduleOpen(false);
                setScheduleSaved(true);
                window.requestAnimationFrame(() =>
                  document.getElementById("content-review-reschedule")?.focus(),
                );
              }}
            />
          )
        }
        scheduleSaved={scheduleSaved}
      />
      <ConfirmActionDialog
        open={reloadOpen}
        onOpenChange={setReloadOpen}
        title={copy.conflict.reload}
        consequence={copy.reloadConfirm}
        confirmLabel={copy.conflict.reload}
        destructive
        reason="none"
        onConfirm={performReload}
      />
      <ConfirmActionDialog
        open={archiveOpen}
        onOpenChange={(open) => {
          setArchiveOpen(open);
          if (!open && publicPreviewOpen)
            window.requestAnimationFrame(() =>
              document.getElementById("content-review-archive")?.focus(),
            );
        }}
        title={copy.archive}
        consequence={copy.archiveConfirm(content.title)}
        confirmLabel={copy.archive}
        destructive
        reason="none"
        onConfirm={async () => {
          if (fromTimingQueue) {
            await runOperation("archive", () => archiveContent.mutateAsync());
            setPublicPreviewOpen(false);
            await navigate({
              to: "/admin/content",
              search: returnSearch,
              hash: "content-timing-results",
            });
          } else {
            const archived = await runOperation("archive", () => archiveContent.mutateAsync())
              .then(() => true)
              .catch(() => false);
            if (archived) {
              setCompletion({
                message: copy.archived,
                nextHref: fromBacklog ? backlogLinks.focusHref : nextRecordHref,
                backHref: fromBacklog ? backlogLinks.filteredHref : listBackHref,
                at: Date.now(),
              });
            }
          }
        }}
      />
      <div className="sticky top-0 z-20 -mx-4 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-3 sm:-mx-6 sm:px-6">
        <div>
          <Link
            to="/admin/content"
            search={returnSearch}
            className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--color-primary)]"
          >
            <ArrowLeft className="h-4 w-4" />
            {backLabel}
          </Link>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-[var(--color-panel)]">{content.title}</h1>
            <StatusPill tone={toneMap[contentStatusTone(content.status)]}>
              {common.statuses[content.status]}
            </StatusPill>
          </div>
          <p className="text-sm text-[var(--color-text-muted)]">
            {formatContentTypeLabel(content.type, language)} · {content.slug}
          </p>
        </div>
        <div className="flex flex-wrap items-start justify-end gap-2">
          {fromTimingQueue && (
            <button
              id={timingReviewTargets.preview}
              type="button"
              onClick={() => setPublicPreviewOpen(true)}
              className="min-h-11 rounded-md border border-[var(--color-border)] px-3 text-sm font-semibold"
            >
              {timing.preview}
            </button>
          )}
          <button
            type="button"
            disabled={!publishAllowed}
            onClick={() => {
              if (publishAllowed)
                void runOperation("publish", () => publishContent.mutateAsync()).catch(
                  () => undefined,
                );
            }}
            className="inline-flex min-h-11 items-center gap-2 rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-bold text-[var(--color-primary-foreground)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] disabled:opacity-60"
          >
            <Send className="h-4 w-4" />
            {copy.publish}
          </button>
          <RecordMoreActions
            label={copy.moreActions}
            open={reviewTarget === timingReviewTargets.archive || undefined}
          >
            <button
              type="button"
              disabled={editorActionPending || contentQuery.isFetching}
              onClick={() => void requestReload()}
              className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-panel)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] disabled:opacity-60"
            >
              <RefreshCw className="h-4 w-4" />
              {copy.refresh}
            </button>
            <button
              id={timingReviewTargets.archive}
              type="button"
              disabled={
                editorActionPending ||
                (fromTimingQueue ? hasDirty || content.status === "archived" : reviewDirty)
              }
              onClick={() => setArchiveOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-panel)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] disabled:opacity-60"
            >
              <Archive className="h-4 w-4" />
              {copy.archive}
            </button>
          </RecordMoreActions>
        </div>
        <div className="w-full text-sm">
          {dirtyPanelNames(editor.dirty).length > 0 ? (
            <DirtyPanelBanner dirty={editor.dirty} />
          ) : (
            <p role="status" className="text-[var(--color-text-muted)]">
              {hasDirty ? copy.unsaved : copy.saved(content.version)}
            </p>
          )}
        </div>
      </div>

      {completion && (
        <FocusCompletion
          variant={isOrdinaryListOrigin ? "record" : "queue"}
          message={completion.message}
          focusKey={completion.at}
          onNext={
            isOrdinaryListOrigin && !hasDirty && !editorActionPending && completion.nextHref
              ? () => {
                  if (listReturn?.nextId)
                    advanceRecordListSelection(
                      "content",
                      recordListActorId,
                      contentId,
                      listReturn.nextId,
                    );
                  const target = completion.nextHref;
                  setCompletion(null);
                  if (target) void navigate({ href: target });
                }
              : undefined
          }
          nextHref={isOrdinaryListOrigin ? undefined : completion.nextHref}
          onBack={
            isOrdinaryListOrigin && !hasDirty && !editorActionPending
              ? () => {
                  setCompletion(null);
                  void navigate({ href: completion.backHref ?? listBackHref });
                }
              : undefined
          }
          backHref={isOrdinaryListOrigin ? undefined : completion.backHref}
        />
      )}

      {reloadFailed ? <p role="alert">{copy.reloadFailed}</p> : null}
      {conflict ? (
        <div role="alert" className="rounded border border-[var(--color-warning)] p-3">
          <p>{copy.conflict.message}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              variant="outline"
              type="button"
              onClick={async () =>
                setComparison(
                  (await fetchAdminJson<ContentDetailResponse>(`/api/admin/content/${contentId}`))
                    .content,
                )
              }
            >
              {copy.conflict.compare}
            </Button>
            <Button variant="outline" type="button" onClick={() => void requestReload()}>
              {copy.conflict.reload}
            </Button>
          </div>
        </div>
      ) : null}
      {comparison ? <ConflictComparison current={content} latest={comparison} /> : null}
      <nav aria-label={copy.history.label} className="flex items-center gap-3">
        <Button
          variant="outline"
          type="button"
          disabled={historyPage === 1 || hasDirty || editorActionPending}
          onClick={() => setHistoryPage((page) => page - 1)}
        >
          {copy.history.previous}
        </Button>
        <span>{copy.history.page(content.history?.page ?? historyPage)}</span>
        <Button
          variant="outline"
          type="button"
          disabled={!content.history?.hasMore || hasDirty || editorActionPending}
          onClick={() => setHistoryPage((page) => page + 1)}
        >
          {copy.history.next}
        </Button>
      </nav>
      <StoryUpdateDraftNotice notice={formatAdopterDraftNotice(updateDraftNotice, language)} />
      {content.revisionId && content.savedReview && (
        <div id="content-panel-sourceReview">
          {content.savedReview.classification === "approved" ? (
            <p role="status" className="whitespace-pre-wrap break-words rounded-lg border p-4">
              <strong>
                {reviewMessages.panel.sectionTitle} · {reviewMessages.classifications.approved}
              </strong>
              <br />
              {content.savedReview.evidence}
            </p>
          ) : (
            <ContentReviewPanel
              key={`${content.revisionId}-${resetKey}`}
              kind="content"
              id={contentId}
              revision={content.revisionId}
              disabled={editorActionPending || (hasDirty && !reviewDirty)}
              savedClassification={content.savedReview.classification}
              savedEvidence={content.savedReview.evidence}
              onDirtyChange={reportReviewDirty}
              onRecorded={(savedReview) => {
                queryClient.setQueriesData<ContentDetailResponse>(
                  { queryKey: ["admin-content-detail", contentId] },
                  (current) =>
                    current && current.content.revisionId === content.revisionId
                      ? { ...current, content: { ...current.content, savedReview } }
                      : current,
                );
                void queryClient.invalidateQueries({ queryKey: ["editorial-review"] });
              }}
            />
          )}
        </div>
      )}
      <ContentRevisionPanel
        content={content}
        disabled={editorActionPending || hasDirty || conflict}
        onRestore={(id) => restoreContent.mutateAsync(id).then(() => undefined)}
      />
      {pendingPublishedMedia > 0 ? (
        <p
          role="status"
          className="rounded-md border border-[var(--color-warning)] bg-[var(--color-warning-highlight)] p-3 text-sm text-[var(--color-warning)]"
        >
          {copy.syncingMedia(pendingPublishedMedia)}
        </p>
      ) : null}
      {validationIssues.length > 0 ? <PublishValidationPanel issues={validationIssues} /> : null}
      <ActionErrors
        errors={[
          updateContent.error,
          updatePublicationMetadata.error,
          publishContent.error,
          archiveContent.error,
          upsertStoryProfile.error,
          createStoryUpdate.error,
          createContentMedia.error,
          editChild.error,
          createContentLink.error,
          removeContentLink.error,
          generateSocialCopy.error,
          updateCopyStatus.error,
          updateSocialCopy.error,
          generateNotificationDrafts.error,
          updateDraftStatus.error,
        ]}
      />

      <DirtyPanelContext.Provider value={reportDirty}>
        <fieldset
          key={`${contentId}-${resetKey}`}
          disabled={editorActionPending || reviewDirty}
          className="space-y-6"
        >
          <ContentEditorForm
            content={content}
            pending={editorActionPending}
            onSave={(form) => runOperation("content", () => updateContent.mutateAsync(form))}
          />

          <details
            open={focusSource || reviewTarget === timingReviewTargets.reschedule || undefined}
            className="rounded-lg border border-[var(--color-border)] p-4"
          >
            <summary className="cursor-pointer font-semibold">{copy.metadata.heading}</summary>
            <PublicationMetadataForm
              content={content}
              focusSource={focusSource}
              pending={editorActionPending}
              onSave={(form) =>
                runOperation("metadata", () => updatePublicationMetadata.mutateAsync(form))
              }
            />
          </details>

          <ContentAuthoringPanels
            content={content}
            pending={editorActionPending}
            generatingUpdateId={generatingUpdateId}
            onRemoveLink={(id) =>
              runOperation(`removeLink:${id}`, () => removeContentLink.mutateAsync(id))
            }
            onCreateLink={(form) => runOperation("link", () => createContentLink.mutateAsync(form))}
            onSaveStoryProfile={(form) =>
              runOperation("profile", () => upsertStoryProfile.mutateAsync(form))
            }
            onCreateStoryUpdate={(form) =>
              runOperation("update", () => createStoryUpdate.mutateAsync(form))
            }
            onEditUpdate={(id, values) =>
              runOperation(`updateEdit:${id}`, () =>
                editChild.mutateAsync({ section: "updates", id, values }),
              )
            }
            onEditMedia={(id, values) =>
              runOperation(`mediaEdit:${id}`, () =>
                editChild.mutateAsync({ section: "media", id, values }),
              )
            }
            onGenerateDrafts={(updateId) => generateNotificationDrafts.mutate(updateId)}
            onCreateMedia={(form) =>
              runOperation("media", () => createContentMedia.mutateAsync(form))
            }
          />
        </fieldset>
      </DirtyPanelContext.Provider>

      <SocialCopyPanel
        key={`${contentId}-${resetKey}`}
        copies={content.socialCopies}
        onGenerate={() => generateSocialCopy.mutate()}
        onUpdateStatus={(copyId, status) => updateCopyStatus.mutate({ copyId, status })}
        onSave={(copyId, patch) => updateSocialCopy.mutate({ copyId, patch })}
        onDirtyChange={reportSocialCopyDirty}
        pendingCopyId={pendingCopyId}
        savingCopyId={savingCopyId}
        generating={generateSocialCopy.isPending}
        disabled={editorActionPending}
      />

      <NotificationDraftPanel
        drafts={content.notificationDrafts}
        onUpdateStatus={(draftId, status) => updateDraftStatus.mutate({ draftId, status })}
        pendingDraftId={pendingDraftId}
        disabled={editorActionPending}
      />
    </div>
  );
}

type ContentFormState = {
  type: ContentType;
  slug: string;
  title: string;
  subtitle: string;
  summary: string;
  body: string;
  ctaLabel: string;
  ctaUrl: string;
  seoTitle: string;
  seoDescription: string;
  ogTitle: string;
  ogDescription: string;
};

type PublicationMetadataFormState = {
  contentClass: NonNullable<ContentDetail["contentClass"]>;
  sourceReference: string;
  contentOwner: string;
  effectiveFrom: string;
  effectiveUntil: string;
};

function PublicationMetadataForm({
  content,
  pending,
  focusSource,
  onSave,
}: {
  content: ContentDetail;
  pending: boolean;
  focusSource?: boolean;
  onSave: (value: PublicationMetadataFormState) => Promise<void>;
}) {
  const copy = useAdminCopy(editorCopy).metadata;
  const sourceInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusSource) sourceInput.current?.focus();
  }, [focusSource]);
  const initial = useMemo<PublicationMetadataFormState>(
    () => ({
      contentClass: content.contentClass ?? "unreviewed",
      sourceReference: content.sourceReference ?? "",
      contentOwner: content.contentOwner ?? "",
      effectiveFrom: content.effectiveFrom ? formatIsoForDatetimeLocal(content.effectiveFrom) : "",
      effectiveUntil: content.effectiveUntil
        ? formatIsoForDatetimeLocal(content.effectiveUntil)
        : "",
    }),
    [content],
  );
  const { form, dirty: metadataDirty, update, markSaved } = useEditorForm("metadata", initial);
  return (
    <form
      className="mt-4 space-y-4"
      onSubmit={async (event) => {
        event.preventDefault();
        try {
          await onSave(form);
          markSaved();
        } catch {
          /* Parent shows the error; preserve input. */
        }
      }}
    >
      <p className="text-sm text-[var(--color-text-muted)]">{copy.intro}</p>
      <div className="grid gap-3 md:grid-cols-3">
        <Field label={copy.classification}>
          <select
            value={form.contentClass}
            onChange={(event) =>
              update(
                "contentClass",
                event.target.value as PublicationMetadataFormState["contentClass"],
              )
            }
            className="w-full rounded-md border p-2"
          >
            <option value="unreviewed">{copy.classes.unreviewed}</option>
            <option value="verified">{copy.classes.verified}</option>
            <option value="demo">{copy.classes.demo}</option>
          </select>
        </Field>
        <Field label={copy.source}>
          <input
            ref={sourceInput}
            id={CONTENT_SOURCE_FIELD_ID}
            value={form.sourceReference}
            onChange={(event) => update("sourceReference", event.target.value)}
            maxLength={500}
            className="w-full rounded-md border p-2"
          />
        </Field>
        <Field label={copy.owner}>
          <input
            value={form.contentOwner}
            onChange={(event) => update("contentOwner", event.target.value)}
            maxLength={120}
            className="w-full rounded-md border p-2"
          />
        </Field>
        <Field label={copy.effectiveFrom}>
          <input
            id={timingReviewTargets.reschedule}
            type="datetime-local"
            value={form.effectiveFrom}
            onChange={(event) => update("effectiveFrom", event.target.value)}
            className="w-full rounded-md border p-2"
          />
        </Field>
        <Field label={copy.effectiveUntil}>
          <input
            type="datetime-local"
            value={form.effectiveUntil}
            onChange={(event) => update("effectiveUntil", event.target.value)}
            className="w-full rounded-md border p-2"
          />
        </Field>
      </div>
      <button
        type="submit"
        disabled={pending || !metadataDirty}
        className="rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-semibold text-[var(--color-primary-foreground)] disabled:opacity-60"
      >
        {copy.save}
      </button>
    </form>
  );
}

type StoryProfileFormState = {
  animalType: AnimalStoryType;
  publicStatus: RescuePublicStatus;
  rescueRegion: string;
  rescueDate: string;
  showOnMap: boolean;
  publicMapLabel: string;
  publicLat: string;
  publicLng: string;
  internalAddress: string;
  internalLocationNotes: string;
  isFeatured: boolean;
};

type StoryUpdateFormState = {
  kind: StoryUpdateKind;
  title: string;
  body: string;
  occurredAt: string;
  visibility: StoryUpdateVisibility;
  shouldGenerateAdopterDrafts: boolean;
};

type ContentMediaFormState = {
  file: File | null;
  storyUpdateId: string;
  altText: string;
  caption: string;
  sortOrder: string;
  isCover: boolean;
};

type ContentLinkFormState = {
  linkedType: ContentLinkType;
  linkedId: string;
  relationship: ContentLinkRelationship;
};

type ContentAuthoringPanelsProps = {
  content: ContentDetail;
  pending: boolean;
  generatingUpdateId?: string | null;
  onRemoveLink?: (id: string) => Promise<void>;
  onCreateLink: (form: ContentLinkFormState) => Promise<void>;
  onSaveStoryProfile: (form: StoryProfileFormState) => Promise<void>;
  onCreateStoryUpdate: (form: StoryUpdateFormState) => Promise<void>;
  onEditUpdate?: (id: string, values: StoryUpdateEditValues) => Promise<void>;
  onEditMedia?: (id: string, values: ContentMediaEditValues) => Promise<void>;
  onGenerateDrafts?: (updateId: string) => void;
  onCreateMedia: (form: ContentMediaFormState) => Promise<void>;
};

export function ContentAuthoringPanels({
  content,
  pending,
  generatingUpdateId,
  onCreateLink,
  onRemoveLink,
  onSaveStoryProfile,
  onCreateStoryUpdate,
  onEditUpdate,
  onEditMedia,
  onGenerateDrafts,
  onCreateMedia,
}: ContentAuthoringPanelsProps) {
  const copy = useAdminCopy(editorCopy).updates;
  return (
    <>
      <section className="grid gap-4 lg:grid-cols-2">
        <LinkedRecords
          content={content}
          pending={pending}
          onCreate={onCreateLink}
          onRemove={onRemoveLink}
        />
        <StoryWallSettings content={content} pending={pending} onSave={onSaveStoryProfile} />
      </section>

      <section id="content-panel-storyUpdates" className="space-y-3">
        <h2 className="text-lg font-bold text-[var(--color-panel)]">{copy.heading}</h2>
        <StoryUpdateCreateForm pending={pending} onCreate={onCreateStoryUpdate} />
        <ContentTimeline
          contentId={content.id}
          updates={content.updates}
          onEditUpdate={onEditUpdate}
          onGenerateDrafts={onGenerateDrafts}
          generatingUpdateId={generatingUpdateId}
          disabled={pending}
        />
      </section>

      <ContentMediaPanel
        content={content}
        pending={pending}
        onCreate={onCreateMedia}
        onEdit={onEditMedia}
      />
    </>
  );
}

function truncateSeoShareSummary(text: string, maxLength: number): string {
  const characters = Array.from(text);
  return characters.length > maxLength ? `${characters.slice(0, maxLength).join("")}…` : text;
}

function ContentEditorForm({
  content,
  pending,
  onSave,
}: {
  content: ContentDetail;
  pending: boolean;
  onSave: (form: ContentFormState) => Promise<void>;
}) {
  const editor = useAdminCopy(editorCopy);
  const copy = editor.form;
  const seoCopy = editor.seoSharePreview;
  const { language } = useAdminLanguage();
  const initialForm = useMemo(() => formFromContent(content), [content]);
  const {
    form,
    dirty: formDirty,
    update: updateField,
    markSaved,
  } = useEditorForm("content", initialForm);

  const seoSummarySource = form.seoTitle.trim() || form.title.trim();
  const seoSummary =
    seoSummarySource === ""
      ? seoCopy.emptySummary
      : truncateSeoShareSummary(seoSummarySource, seoCopy.summaryTruncate);

  return (
    <form
      id="content-panel-basic"
      tabIndex={-1}
      onSubmit={async (event) => {
        event.preventDefault();
        try {
          await onSave(form);
          markSaved();
        } catch {
          // Mutation errors are rendered by the parent; keep the dirty form intact.
        }
      }}
      className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--color-panel)]">{copy.heading}</h2>
        </div>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex items-center gap-2 rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-bold text-[var(--color-primary-foreground)] disabled:opacity-60"
        >
          <Save className="h-4 w-4" />
          {pending ? copy.saving : copy.save}
        </button>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <Field label={copy.title}>
          <input
            required
            maxLength={CONTENT_TITLE_MAX}
            value={form.title}
            onChange={(event) => updateField("title", event.target.value)}
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          />
        </Field>
        <Field label={copy.slug}>
          <input
            required
            pattern={CONTENT_SLUG_INPUT_PATTERN}
            value={form.slug}
            onChange={(event) => updateField("slug", event.target.value)}
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          />
        </Field>
        <Field label={copy.type}>
          <select
            value={form.type}
            onChange={(event) => updateField("type", event.target.value as ContentType)}
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          >
            {(["rescue_story", "event", "charity_market", "report"] as ContentType[]).map(
              (type) => (
                <option key={type} value={type}>
                  {formatContentTypeLabel(type, language)}
                </option>
              ),
            )}
          </select>
        </Field>
        <Field label={copy.subtitle}>
          <input
            maxLength={CONTENT_TEXT_MAX.subtitle}
            value={form.subtitle}
            onChange={(event) => updateField("subtitle", event.target.value)}
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          />
        </Field>
      </div>

      <Field label={copy.summary}>
        <textarea
          required
          rows={3}
          maxLength={CONTENT_SUMMARY_MAX}
          value={form.summary}
          onChange={(event) => updateField("summary", event.target.value)}
          className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
        />
      </Field>
      <Field label={copy.body}>
        <textarea
          rows={7}
          maxLength={CONTENT_TEXT_MAX.body}
          value={form.body}
          onChange={(event) => updateField("body", event.target.value)}
          className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
        />
      </Field>

      <div className="grid gap-3 md:grid-cols-2">
        <Field label={copy.ctaLabel}>
          <input
            maxLength={CONTENT_TEXT_MAX.ctaLabel}
            value={form.ctaLabel}
            onChange={(event) => updateField("ctaLabel", event.target.value)}
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          />
        </Field>
        <Field label={copy.ctaUrl}>
          <input
            value={form.ctaUrl}
            onChange={(event) => updateField("ctaUrl", event.target.value)}
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          />
        </Field>
      </div>

      <details
        key={`seo-share-preview-${content.version}`}
        className="rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-3"
      >
        <summary className="cursor-pointer text-sm font-semibold text-[var(--color-panel)]">
          {seoCopy.disclosureTitle}
          <span className="ml-2 font-normal text-[var(--color-text-muted)]">{seoSummary}</span>
        </summary>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <Field label={copy.seoTitle}>
            <input
              maxLength={CONTENT_TEXT_MAX.seoTitle}
              value={form.seoTitle}
              onChange={(event) => updateField("seoTitle", event.target.value)}
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
            />
          </Field>
          <Field label={copy.seoDescription}>
            <input
              maxLength={CONTENT_TEXT_MAX.seoDescription}
              value={form.seoDescription}
              onChange={(event) => updateField("seoDescription", event.target.value)}
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
            />
          </Field>
          <Field label={copy.ogTitle}>
            <input
              maxLength={CONTENT_TEXT_MAX.ogTitle}
              value={form.ogTitle}
              onChange={(event) => updateField("ogTitle", event.target.value)}
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
            />
          </Field>
          <Field label={copy.ogDescription}>
            <input
              maxLength={CONTENT_TEXT_MAX.ogDescription}
              value={form.ogDescription}
              onChange={(event) => updateField("ogDescription", event.target.value)}
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
            />
          </Field>
        </div>
      </details>
    </form>
  );
}

const emptyContentLink: ContentLinkFormState = {
  linkedType: "adoption_case",
  linkedId: "",
  relationship: "adopter",
};

const emptyStoryUpdate: StoryUpdateFormState = {
  kind: "general",
  title: "",
  body: "",
  occurredAt: "",
  visibility: "public",
  shouldGenerateAdopterDrafts: false,
};

const emptyContentMedia: ContentMediaFormState = {
  file: null,
  storyUpdateId: "",
  altText: "",
  caption: "",
  sortOrder: "0",
  isCover: false,
};

function LinkedRecords({
  content,
  pending,
  onCreate,
  onRemove,
}: {
  content: ContentDetail;
  pending: boolean;
  onRemove?: (id: string) => Promise<void>;
  onCreate: (form: ContentLinkFormState) => Promise<void>;
}) {
  const copy = useAdminCopy(editorCopy).links;
  const { language } = useAdminLanguage();
  const { form, setForm } = useEditorForm("link", emptyContentLink);
  type Link = ContentDetail["links"][number];
  const [removing, setRemoving] = useState<Link | null>(null);
  const linkLabel = (link: Link) =>
    link.label == null ? link.linkedId : contentServerMessage(link.label, language);
  const [linkedLabel, setLinkedLabel] = useState("");

  return (
    <section
      id="content-panel-related"
      className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
    >
      <ConfirmActionDialog
        open={Boolean(removing)}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title={copy.remove(removing ? linkLabel(removing) : "")}
        consequence={copy.removePrompt}
        confirmLabel={copy.remove(removing ? linkLabel(removing) : "")}
        destructive
        reason="none"
        onConfirm={async () => {
          if (removing) await onRemove?.(removing.id);
        }}
      />
      <h2 className="text-lg font-bold text-[var(--color-panel)]">{copy.heading}</h2>
      <form
        className="mt-3 grid gap-3 md:grid-cols-[1fr_1.2fr_1fr_auto]"
        onSubmit={async (event) => {
          event.preventDefault();
          try {
            await onCreate(form);
          } catch {
            return;
          }
          setForm(emptyContentLink);
          setLinkedLabel("");
        }}
      >
        <Field label={copy.type}>
          <select
            value={form.linkedType}
            onChange={(event) => {
              setForm((current) => ({
                ...current,
                linkedType: event.target.value as ContentLinkType,
                linkedId: "",
              }));
              setLinkedLabel("");
            }}
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          >
            {(
              [
                "animal",
                "adoption_case",
                "successful_adoption",
                "supporter",
                "volunteer_activity",
              ] as ContentLinkType[]
            ).map((linkedType) => (
              <option key={linkedType} value={linkedType}>
                {copy.types[linkedType]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={copy.record}>
          <LinkedRecordPicker
            linkedType={form.linkedType}
            value={form.linkedId}
            label={linkedLabel}
            disabled={pending}
            onChange={(pick) => {
              setForm((current) => ({ ...current, linkedId: pick.id }));
              setLinkedLabel(pick.label);
            }}
          />
        </Field>
        <Field label={copy.relationship}>
          <select
            value={form.relationship}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                relationship: event.target.value as ContentLinkRelationship,
              }))
            }
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          >
            {(
              [
                "primary_subject",
                "related_case",
                "adopter",
                "volunteer_context",
                "other",
              ] as ContentLinkRelationship[]
            ).map((relationship) => (
              <option key={relationship} value={relationship}>
                {copy.relationships[relationship]}
              </option>
            ))}
          </select>
        </Field>
        <button
          type="submit"
          disabled={pending || !form.linkedId}
          className="mt-6 inline-flex items-center justify-center gap-2 rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-bold text-[var(--color-primary-foreground)] disabled:opacity-60"
        >
          <Plus className="h-4 w-4" />
          {copy.add}
        </button>
      </form>
      <div className="mt-3 space-y-2">
        {content.links.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">{copy.empty}</p>
        ) : (
          content.links.map((link) => (
            <div
              key={link.id}
              className="rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-3 text-sm"
            >
              <p className="font-semibold text-[var(--color-panel)]">{linkLabel(link)}</p>
              <p className="text-xs text-[var(--color-text-muted)]">
                {copy.types[link.linkedType]} · {copy.relationships[link.relationship]}
              </p>
              {onRemove && (
                <button
                  type="button"
                  className="mt-2 underline"
                  disabled={pending}
                  onClick={() => setRemoving(link)}
                >
                  {copy.remove(linkLabel(link))}
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  );
}

function StoryWallSettings({
  content,
  pending,
  onSave,
}: {
  content: ContentDetail;
  pending: boolean;
  onSave: (form: StoryProfileFormState) => Promise<void>;
}) {
  const copy = useAdminCopy(editorCopy).wall;
  const initialForm = useMemo(() => storyProfileFormFromContent(content), [content]);
  const { form, setForm, markSaved } = useEditorForm("profile", initialForm);

  if (content.type !== "rescue_story") {
    return (
      <section
        id="content-panel-storyWall"
        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
      >
        <h2 className="text-lg font-bold text-[var(--color-panel)]">{copy.heading}</h2>
        <p className="mt-3 text-sm text-[var(--color-text-muted)]">{copy.notNeeded}</p>
      </section>
    );
  }

  return (
    <section
      id="content-panel-storyWall"
      className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
    >
      <h2 className="text-lg font-bold text-[var(--color-panel)]">{copy.heading}</h2>
      <form
        className="mt-3 space-y-3"
        onSubmit={async (event) => {
          event.preventDefault();
          try {
            await onSave(form);
            markSaved();
          } catch {
            /* Preserve unsaved profile; parent renders error. */
          }
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={copy.animal}>
            <select
              value={form.animalType}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  animalType: event.target.value as AnimalStoryType,
                }))
              }
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
            >
              {(["cat", "dog", "mixed", "unknown"] as AnimalStoryType[]).map((animalType) => (
                <option key={animalType} value={animalType}>
                  {copy.animalTypes[animalType]}
                </option>
              ))}
            </select>
          </Field>
          <Field label={copy.publicStatus}>
            <select
              value={form.publicStatus}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  publicStatus: event.target.value as RescuePublicStatus,
                }))
              }
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
            >
              {(
                [
                  "rescued",
                  "medical_care",
                  "foster_recovery",
                  "ready_for_adoption",
                  "adopted",
                  "sponsor_needed",
                  "closed",
                ] as RescuePublicStatus[]
              ).map((publicStatus) => (
                <option key={publicStatus} value={publicStatus}>
                  {copy.publicStatuses[publicStatus]}
                </option>
              ))}
            </select>
          </Field>
          <Field label={copy.region}>
            <input
              required
              value={form.rescueRegion}
              onChange={(event) =>
                setForm((current) => ({ ...current, rescueRegion: event.target.value }))
              }
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
            />
          </Field>
          <Field label={copy.date}>
            <input
              type="date"
              value={form.rescueDate}
              onChange={(event) =>
                setForm((current) => ({ ...current, rescueDate: event.target.value }))
              }
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
            />
          </Field>
          <Field label={copy.mapLabel}>
            <input
              value={form.publicMapLabel}
              onChange={(event) =>
                setForm((current) => ({ ...current, publicMapLabel: event.target.value }))
              }
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
            />
          </Field>
          <Field label={copy.latitude}>
            <input
              inputMode="decimal"
              value={form.publicLat}
              onChange={(event) =>
                setForm((current) => ({ ...current, publicLat: event.target.value }))
              }
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
            />
          </Field>
          <Field label={copy.longitude}>
            <input
              inputMode="decimal"
              value={form.publicLng}
              onChange={(event) =>
                setForm((current) => ({ ...current, publicLng: event.target.value }))
              }
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
            />
          </Field>
          <Field label={copy.address}>
            <input
              maxLength={CONTENT_CHILD_TEXT_MAX.internalAddress}
              value={form.internalAddress}
              onChange={(event) =>
                setForm((current) => ({ ...current, internalAddress: event.target.value }))
              }
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
            />
          </Field>
        </div>
        <Field label={copy.notes}>
          <textarea
            rows={2}
            maxLength={CONTENT_CHILD_TEXT_MAX.internalLocationNotes}
            value={form.internalLocationNotes}
            onChange={(event) =>
              setForm((current) => ({ ...current, internalLocationNotes: event.target.value }))
            }
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          />
        </Field>
        <div className="flex flex-wrap items-center gap-4 text-sm font-semibold text-[var(--color-panel)]">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.showOnMap}
              onChange={(event) =>
                setForm((current) => ({ ...current, showOnMap: event.target.checked }))
              }
            />
            {copy.showOnMap}
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.isFeatured}
              onChange={(event) =>
                setForm((current) => ({ ...current, isFeatured: event.target.checked }))
              }
            />
            {copy.featured}
          </label>
        </div>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex items-center gap-2 rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-bold text-[var(--color-primary-foreground)] disabled:opacity-60"
        >
          <Save className="h-4 w-4" />
          {copy.save}
        </button>
      </form>
    </section>
  );
}

function StoryUpdateCreateForm({
  pending,
  onCreate,
}: {
  pending: boolean;
  onCreate: (form: StoryUpdateFormState) => Promise<void>;
}) {
  const copy = useAdminCopy(editorCopy).updates;
  const common = useAdminCopy(contentCommonCopy);
  const { form, setForm } = useEditorForm("update", emptyStoryUpdate);

  return (
    <form
      className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
      onSubmit={async (event) => {
        event.preventDefault();
        try {
          await onCreate(form);
        } catch {
          return;
        }
        setForm(emptyStoryUpdate);
      }}
    >
      <div className="grid gap-3 md:grid-cols-[1fr_1.4fr_1fr_1fr]">
        <Field label={copy.type}>
          <select
            value={form.kind}
            onChange={(event) =>
              setForm((current) => ({ ...current, kind: event.target.value as StoryUpdateKind }))
            }
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          >
            {(
              ["medical", "care", "photo", "foster", "adoption", "general"] as StoryUpdateKind[]
            ).map((kind) => (
              <option key={kind} value={kind}>
                {common.updateKinds[kind]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={copy.title}>
          <input
            required
            value={form.title}
            onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          />
        </Field>
        <Field label={copy.occurredAt}>
          <input
            required
            type="datetime-local"
            value={form.occurredAt}
            onChange={(event) =>
              setForm((current) => ({ ...current, occurredAt: event.target.value }))
            }
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          />
        </Field>
        <Field label={copy.visibility}>
          <select
            value={form.visibility}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                visibility: event.target.value as StoryUpdateVisibility,
              }))
            }
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          >
            {(["public", "internal"] as StoryUpdateVisibility[]).map((visibility) => (
              <option key={visibility} value={visibility}>
                {common.visibility[visibility]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label={copy.body}>
        <textarea
          rows={3}
          maxLength={CONTENT_CHILD_TEXT_MAX.storyUpdateBody}
          value={form.body}
          onChange={(event) => setForm((current) => ({ ...current, body: event.target.value }))}
          className="mt-1 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
        />
      </Field>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <label className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--color-panel)]">
          <input
            type="checkbox"
            checked={form.shouldGenerateAdopterDrafts}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                shouldGenerateAdopterDrafts: event.target.checked,
              }))
            }
          />
          {copy.allowDrafts}
        </label>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex items-center gap-2 rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-bold text-[var(--color-primary-foreground)] disabled:opacity-60"
        >
          <Plus className="h-4 w-4" />
          {copy.add}
        </button>
      </div>
    </form>
  );
}

function ContentMediaPanel({
  content,
  pending,
  onCreate,
  onEdit,
}: {
  content: ContentDetail;
  pending: boolean;
  onCreate: (form: ContentMediaFormState) => Promise<void>;
  onEdit?: ContentAuthoringPanelsProps["onEditMedia"];
}) {
  const copy = useAdminCopy(editorCopy).media;
  const { form, setForm } = useEditorForm("media", emptyContentMedia);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const coverAllowed = canSetMediaAsCover(content.updates, form.storyUpdateId);
  const coverNoteId = useId();

  return (
    <section
      id="content-panel-media"
      className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
    >
      <div>
        <h2 className="text-lg font-bold text-[var(--color-panel)]">{copy.heading}</h2>
        <p className="text-sm text-[var(--color-text-muted)]">{copy.intro1}</p>
        <p className="text-sm text-[var(--color-text-muted)]">{copy.intro2}</p>
      </div>
      <form
        className="grid gap-3 md:grid-cols-3"
        onSubmit={async (event) => {
          event.preventDefault();
          try {
            await onCreate(form);
          } catch {
            return;
          }
          setForm(emptyContentMedia);
          if (fileInputRef.current) fileInputRef.current.value = "";
        }}
      >
        <Field label={copy.file}>
          <input
            required
            type="file"
            accept="image/*"
            ref={fileInputRef}
            onChange={(event) =>
              setForm((current) => ({ ...current, file: event.target.files?.[0] ?? null }))
            }
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          />
        </Field>
        <Field label={copy.update}>
          <select
            value={form.storyUpdateId}
            onChange={(event) => {
              const storyUpdateId = event.target.value;
              setForm((current) => ({
                ...current,
                storyUpdateId,
                // An internal update's image cannot be the cover (BUG-69).
                isCover: canSetMediaAsCover(content.updates, storyUpdateId) && current.isCover,
              }));
            }}
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          >
            <option value="">{copy.whole}</option>
            {content.updates.map((update) => (
              <option key={update.id} value={update.id}>
                {copy.updateOption(update.title, update.visibility === "internal")}
              </option>
            ))}
          </select>
        </Field>
        <Field label={copy.altText}>
          <input
            required
            value={form.altText}
            onChange={(event) =>
              setForm((current) => ({ ...current, altText: event.target.value }))
            }
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          />
        </Field>
        <Field label={copy.caption}>
          <input
            maxLength={CONTENT_CHILD_TEXT_MAX.mediaCaption}
            value={form.caption}
            onChange={(event) =>
              setForm((current) => ({ ...current, caption: event.target.value }))
            }
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          />
        </Field>
        <Field label={copy.sortOrder}>
          <input
            inputMode="numeric"
            value={form.sortOrder}
            onChange={(event) =>
              setForm((current) => ({ ...current, sortOrder: event.target.value }))
            }
            className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2"
          />
        </Field>
        <label className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--color-panel)] md:col-span-2">
          <input
            type="checkbox"
            checked={coverAllowed && form.isCover}
            disabled={!coverAllowed}
            aria-describedby={coverAllowed ? undefined : coverNoteId}
            onChange={(event) =>
              setForm((current) => ({ ...current, isCover: event.target.checked }))
            }
          />
          {copy.cover}
        </label>
        {coverAllowed ? null : (
          <p id={coverNoteId} className="text-sm text-[var(--color-text-muted)] md:col-span-3">
            {copy.coverInternal}
          </p>
        )}
        <button
          type="submit"
          disabled={pending || !form.file}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-bold text-[var(--color-primary-foreground)] disabled:opacity-60"
        >
          <Plus className="h-4 w-4" />
          {copy.add}
        </button>
      </form>
      <div className="grid gap-3 md:grid-cols-3">
        {content.media.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">{copy.empty}</p>
        ) : (
          content.media.map((item) => (
            <ContentMediaEditor
              key={item.id}
              media={
                content.coverMediaId ? { ...item, isCover: item.id === content.coverMediaId } : item
              }
              linkedUpdate={content.updates.find((update) => update.id === item.storyUpdateId)}
              disabled={pending}
              onSave={onEdit ? (values) => onEdit(item.id, values) : undefined}
            />
          ))
        )}
      </div>
    </section>
  );
}

/**
 * The checks that stopped a publish, in the admin's language, each with a link to the field that
 * fixes it (audit #10). The server names the field; the instruction is ours.
 */
export function PublishValidationPanel({ issues }: { issues: PublishValidationIssue[] }) {
  const copy = useAdminCopy(editorCopy).publishIssues;
  return (
    <section className="rounded-lg border border-[var(--color-warning)] bg-[var(--color-surface)] p-4">
      <h2 className="font-bold text-[var(--color-panel)]">{copy.heading}</h2>
      <ul className="mt-2 space-y-1 text-sm text-[var(--color-text)]">
        {issues.map((issue) => {
          const anchor = publishIssueAnchor(issue.field);
          const message = isKnownPublishIssueField(issue.field)
            ? copy.messages[issue.field]
            : copy.unknown(issue.field, issue.message);
          return (
            <li key={`${issue.field}-${issue.message}`}>
              <span className="font-semibold text-[var(--color-warning)]">{message}</span>
              {anchor ? (
                <a href={anchor} className="ml-2 font-semibold underline">
                  {copy.fix}
                </a>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * The fields another editor changed, from the version this editor loaded to the latest one
 * (audit #6). The old comparison showed only title, summary and body, which hid a changed
 * publication owner.
 */
export function ConflictComparison({
  current,
  latest,
}: {
  current: ContentDetail;
  latest: ContentDetail;
}) {
  const editor = useAdminCopy(editorCopy);
  const copy = editor.conflict;
  const { language } = useAdminLanguage();
  const changes = contentConflictChanges(current, latest);
  const display = (change: { field: string; latest: string }) => {
    if (change.latest === "") return copy.empty;
    if (change.field === "contentClass")
      return (
        editor.metadata.classes[change.latest as keyof typeof editor.metadata.classes] ??
        change.latest
      );
    if (change.field === "type")
      return formatContentTypeLabel(change.latest as ContentType, language);
    if ((CONTENT_CONFLICT_DATETIME_FIELDS as readonly string[]).includes(change.field))
      return formatIsoForDatetimeLocal(change.latest) || copy.empty;
    return change.latest;
  };
  return (
    <details open>
      <summary>{copy.latest(latest.version)}</summary>
      <p className="mt-2 text-sm font-semibold text-[var(--color-panel)]">
        {changes.length > 0 ? copy.changed : copy.none}
      </p>
      {changes.length > 0 ? (
        <dl className="mt-2 space-y-2 text-sm">
          {changes.map((change) => (
            <div key={change.field}>
              <dt className="font-semibold text-[var(--color-panel)]">
                {copy.fields[change.field]}
              </dt>
              <dd className="whitespace-pre-wrap break-words">{display(change)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </details>
  );
}

/**
 * What the editor's actions failed with. A content error is written from its code, a lifecycle
 * failure from the code the server sent, a session error is translated, and any other reason
 * (the server's, in English) is shown as it came.
 */
export function ActionErrors({ errors }: { errors: unknown[] }) {
  const common = useAdminCopy(contentCommonCopy);
  const { language } = useAdminLanguage();
  const visibleErrors = errors.filter(
    (error): error is Error => error instanceof Error && !(error instanceof PublishValidationError),
  );
  if (visibleErrors.length === 0) return null;

  return (
    <div
      role="alert"
      className="rounded-lg border border-[var(--color-error)] bg-[var(--color-surface)] p-3 text-sm font-semibold text-[var(--color-error)]"
    >
      {visibleErrors.map((error) => {
        // An error with a reason of its own (an unpublished story) is explained before the
        // generic lifecycle text, which would call it an internal failure.
        const explained = contentApiErrorLines(error, language);
        if (explained)
          return explained.map((line) => <p key={`${error.message}:${line}`}>{line}</p>);
        const failure = contentFailure(error);
        const message = failure.code
          ? common.errors[failure.code]
          : (contentLifecycleErrorMessage(failure.cause, language) ??
            adminErrorMessage(failure.cause, language) ??
            "");
        return <p key={error.message}>{message}</p>;
      })}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 text-sm font-semibold text-[var(--color-panel)]">
      {label}
      {children}
    </label>
  );
}

function formFromContent(content: ContentDetail): ContentFormState {
  return {
    type: content.type,
    slug: content.slug,
    title: content.title,
    subtitle: content.subtitle ?? "",
    summary: content.summary,
    body: content.body ?? "",
    ctaLabel: content.ctaLabel ?? "",
    ctaUrl: content.ctaUrl ?? "",
    seoTitle: content.seoTitle ?? "",
    seoDescription: content.seoDescription ?? "",
    ogTitle: content.ogTitle ?? "",
    ogDescription: content.ogDescription ?? "",
  };
}

function normalizeForm(form: ContentFormState) {
  const draft = form;
  return {
    ...draft,
    subtitle: emptyToNull(form.subtitle),
    body: emptyToNull(form.body),
    ctaLabel: emptyToNull(form.ctaLabel),
    ctaUrl: emptyToNull(form.ctaUrl),
    seoTitle: emptyToNull(form.seoTitle),
    seoDescription: emptyToNull(form.seoDescription),
    ogTitle: emptyToNull(form.ogTitle),
    ogDescription: emptyToNull(form.ogDescription),
  };
}

function storyProfileFormFromContent(content: ContentDetail): StoryProfileFormState {
  const profile = content.storyProfile;
  return {
    animalType: profile?.animalType ?? "unknown",
    publicStatus: profile?.publicStatus ?? "rescued",
    rescueRegion: profile?.rescueRegion ?? "",
    rescueDate: profile?.rescueDate ?? "",
    showOnMap: profile?.showOnMap ?? false,
    publicMapLabel: profile?.publicMapLabel ?? "",
    publicLat:
      profile?.publicLat === null || profile?.publicLat === undefined
        ? ""
        : String(profile.publicLat),
    publicLng:
      profile?.publicLng === null || profile?.publicLng === undefined
        ? ""
        : String(profile.publicLng),
    internalAddress: profile?.internalAddress ?? "",
    internalLocationNotes: profile?.internalLocationNotes ?? "",
    isFeatured: profile?.isFeatured ?? false,
  };
}

function normalizeStoryProfileForm(form: StoryProfileFormState) {
  return {
    ...form,
    rescueDate: emptyToNull(form.rescueDate),
    publicMapLabel: emptyToNull(form.publicMapLabel),
    publicLat: nullableNumber(form.publicLat),
    publicLng: nullableNumber(form.publicLng),
    internalAddress: emptyToNull(form.internalAddress),
    internalLocationNotes: emptyToNull(form.internalLocationNotes),
  };
}

function normalizeStoryUpdateForm(form: StoryUpdateFormState) {
  return {
    ...form,
    body: emptyToNull(form.body),
    occurredAt: parseDatetimeLocalToIso(form.occurredAt),
  };
}

// Extracted from createContentMedia's mutationFn so the real fetchAdminJson/
// getSupabaseClient wiring (not just uploadContentMediaImage's injected fakes)
// has a unit test to exercise directly, without needing a DOM to drive the
// form's submit event.
type CachedMediaUpload = {
  token: string;
  path: string;
  bucket: string;
  uploadSessionId: string;
  uploaded: boolean;
};
const pendingMediaUploads = new WeakMap<File, Map<string, CachedMediaUpload>>();
export async function createContentMediaWithUpload(
  contentId: string,
  body: ContentMediaFormState,
  expectedVersion?: number,
) {
  if (!body.file) throw new ContentAdminError("choose_image");
  if (expectedVersion === undefined) throw new ContentAdminError("reload_before_upload");
  const cacheKey = `${contentId}:${expectedVersion}:${body.storyUpdateId}`;
  const sessions = pendingMediaUploads.get(body.file) ?? new Map<string, CachedMediaUpload>();
  pendingMediaUploads.set(body.file, sessions);
  let target = sessions.get(cacheKey);
  const finalize = async (path: string, sessionId: string) =>
    fetchAdminJson<{ id: string }>(`/api/admin/content/${contentId}/media`, {
      method: "POST",
      body: JSON.stringify({
        ...normalizeContentMediaForm({ ...body, storagePath: path }),
        uploadSessionId: sessionId,
        expectedVersion,
      }),
    });
  if (target && !target.uploaded) {
    try {
      const recovered = await finalize(target.path, target.uploadSessionId);
      sessions.delete(cacheKey);
      return recovered;
    } catch (error) {
      if (isUploadSessionExpired(error)) {
        // The cached session can never be finalized now (BUG-69): start a new one.
        sessions.delete(cacheKey);
        target = undefined;
      } else if (
        !error ||
        typeof error !== "object" ||
        !("status" in error) ||
        error.status !== 404
      )
        throw error;
    }
  }

  const storagePath = await uploadContentMediaImage({
    file: body.file,
    contentId,
    storyUpdateId: emptyToNull(body.storyUpdateId),
    requestUploadTarget: async (input) => {
      if (!target) {
        const allocated = await fetchAdminJson<Omit<CachedMediaUpload, "uploaded">>(
          `/api/admin/content/${contentId}/media-upload-target`,
          { method: "POST", body: JSON.stringify({ ...input, expectedVersion }) },
        );
        if (allocated.bucket !== "content-media-private" || !allocated.uploadSessionId)
          throw new ContentAdminError("no_upload_target");
        target = { ...allocated, uploaded: false };
        sessions.set(cacheKey, target);
      }
      return target;
    },
    uploadToSignedUrl: async (path, token, file) => {
      if (!target || target.uploaded) return;
      const { error } = await getSupabaseClient()
        .storage.from(target.bucket)
        .uploadToSignedUrl(path, token, file, { contentType: file.type });
      if (error) throw error;
      target.uploaded = true;
    },
  });
  if (!target) throw new Error("Missing upload session");
  let result: Awaited<ReturnType<typeof finalize>>;
  try {
    result = await finalize(storagePath, target.uploadSessionId);
  } catch (error) {
    // An expired session is never reused: the admin's retry opens a new one (BUG-69).
    if (isUploadSessionExpired(error)) sessions.delete(cacheKey);
    throw error;
  }
  sessions.delete(cacheKey);
  return result;
}

function normalizeContentMediaForm(form: ContentMediaFormState & { storagePath: string }) {
  return {
    storyUpdateId: emptyToNull(form.storyUpdateId),
    storagePath: form.storagePath,
    altText: form.altText,
    caption: emptyToNull(form.caption),
    sortOrder: Number(form.sortOrder || 0),
    isCover: form.isCover,
  };
}

function emptyToNull(value: string) {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function nullableNumber(value: string) {
  const trimmed = value.trim();
  return trimmed ? Number(trimmed) : null;
}

class PublishValidationError extends Error {
  constructor(public issues: PublishValidationIssue[]) {
    super("Content item cannot be published");
  }
}

async function publishWithValidation(
  contentId: string,
  expectedVersion?: number,
  revisionId?: string | null,
) {
  if (expectedVersion === undefined || !revisionId)
    throw new ContentAdminError("save_before_publish");
  const token = await getAdminAccessToken();
  const response = await fetch(`/api/admin/content/${contentId}/publish`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      expectedVersion,
      revisionId,
      idempotencyKey: `content-publish-${contentId}-${expectedVersion}-${revisionId}`,
    }),
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const issues = Array.isArray(body.issues) ? body.issues : [];
    if (issues.length > 0) throw new PublishValidationError(issues);
    const error = new Error(
      typeof body.error === "string"
        ? body.error
        : typeof body.error?.message === "string"
          ? body.error.message // admin-error-render-ok: the server's reason, read into the thrown Error
          : "API request failed",
    );
    throw Object.assign(error, { status: response.status });
  }

  return body as ContentDetailResponse;
}
