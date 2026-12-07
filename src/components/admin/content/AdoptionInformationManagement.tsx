import { Button } from "@/components/ui/button";
import {
  AdoptionInstructionsManagement,
  type AdoptionInstructionEditorHandle,
} from "./AdoptionInstructionsManagement";
import { useEffect, useMemo, useRef, useState } from "react";
import { useBlocker } from "@tanstack/react-router";
import { ChevronDown, ChevronUp, Plus, Search, Trash2 } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchAdminJson } from "../../../lib/admin/http";
import { adminErrorMessage } from "../../../lib/admin/session";
import type {
  ReorderFeesInput,
  UpdateFeeContentInput,
  CreateEstateInput,
  EstateContentFields,
  UpdateEstateInput,
  SetEstatePublicationInput,
} from "../../../lib/adoptionInformation/schemas";
import type {
  AdminAdoptionInformationPage,
  AdoptionFee,
  AdoptionInformationResource,
  AdoptionRuleContent,
  CareTopic,
  DogFriendlyEstate,
} from "../../../lib/adoptionInformation/types";
import { AdoptionRulesManagement, type RuleDraft } from "./AdoptionRulesManagement";
import { CareTopicsManagement, type CareTopicDraft } from "./CareTopicsManagement";
import {
  careTopicDraftDirty,
  estateDraftDirty,
  feeDraftDirty,
  NEW_ESTATE_FIELDS,
  ruleDraftDirty,
  withDirtyKey,
} from "./adoptionDraftGuards";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy } from "../i18n/copy";
import { LoadFailure, type ViewLoadFailure } from "../LoadFailure";
import { TablePager } from "../TablePager";
import { adoptionInformationCopy } from "./adoptionInformationCopy";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../ui/alert-dialog";
import { ConfirmActionDialog } from "../ConfirmActionDialog";
import { requiredReasonDialog } from "../confirmActionState";
import { estateDeleteRequest, sendEstateDelete } from "./estateDelete";

export const ADOPTION_INFORMATION_QUERY_KEY = ["admin-adoption-information"] as const;

export type AdoptionContentTab = AdoptionInformationResource | "page";

type LeaveProblemCode = keyof typeof adoptionInformationCopy.zh.leave.problems;
/** Why the leave dialog stays open: a code, and the error the save gave, if any. */
type LeaveProblem = { code: LeaveProblemCode; cause?: unknown };

type InitialData = {
  fees: AdminAdoptionInformationPage;
  estates: AdminAdoptionInformationPage;
};

type SearchInput = {
  resource: AdoptionInformationResource;
  q?: string;
  page?: number;
  pageSize?: number;
};

export function buildAdoptionInformationSearchParams(input: SearchInput) {
  const params = new URLSearchParams({
    resource: input.resource,
    page: String(Math.max(1, Math.trunc(input.page ?? 1))),
    pageSize: String(Math.min(50, Math.max(1, Math.trunc(input.pageSize ?? 50)))),
  });
  if (input.q?.trim()) params.set("q", input.q.trim());
  return params;
}

export function invalidateAdoptionInformationQueries(client: {
  invalidateQueries(input: { queryKey: readonly string[] }): Promise<unknown>;
}) {
  return client.invalidateQueries({ queryKey: ADOPTION_INFORMATION_QUERY_KEY });
}

export function AdoptionInformationManagement({
  initialData,
  initialTab = "fees",
}: {
  initialData?: InitialData;
  /** The tab shown first. The route leaves it at the first tab; tests open the others. */
  initialTab?: AdoptionContentTab;
}) {
  if (initialData) {
    return <AdoptionInformationManagementView activeTab="fees" data={initialData.fees} query="" />;
  }
  return <AdoptionInformationManagementRuntime initialTab={initialTab} />;
}

export function AdoptionContentTabs({
  activeTab,
  onTabChange,
}: {
  activeTab: AdoptionContentTab;
  onTabChange: (tab: AdoptionContentTab) => void;
}) {
  const copy = useAdminCopy(adoptionInformationCopy);
  return (
    <div className="flex gap-2 border-b border-[var(--color-border)]" role="tablist">
      {(["fees", "page", "estates", "rules", "careTopics"] as const).map((value) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={activeTab === value}
          onClick={() => onTabChange(value)}
          className="px-4 py-3 text-sm font-semibold aria-selected:border-b-2 aria-selected:border-[var(--color-primary)] aria-selected:text-[var(--color-primary)]"
        >
          {copy.tabs[value]}
        </button>
      ))}
    </div>
  );
}

type MutationInput =
  | { action: "fee-content"; input: UpdateFeeContentInput }
  | { action: "create-estate"; input: CreateEstateInput }
  | { action: "update-estate"; input: UpdateEstateInput }
  | { action: "publish-estate"; input: SetEstatePublicationInput }
  | { action: "delete-estate"; id: string; reason: string }
  | { action: "move-fees"; input: ReorderFeesInput };

function AdoptionInformationManagementRuntime({ initialTab }: { initialTab: AdoptionContentTab }) {
  const copy = useAdminCopy(adoptionInformationCopy);
  const { language } = useAdminLanguage();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<AdoptionContentTab>(initialTab);
  const [pageDirty, setPageDirty] = useState(false);
  // Rules and care-topic forms are local to their tab components, which unmount when the staff
  // member switches tabs. Keep their drafts here so typed content survives the switch.
  const [ruleDraft, setRuleDraft] = useState<RuleDraft | null>(null);
  const [careTopicDraft, setCareTopicDraft] = useState<CareTopicDraft | null>(null);
  // Fee and estate editors keep their drafts locally (they do not survive a tab switch), so the
  // runtime only needs to know which of them hold unsaved work, to guard the switch and a leave.
  const [feeDirtyIds, setFeeDirtyIds] = useState<ReadonlySet<string>>(() => new Set());
  const [estateDirtyKeys, setEstateDirtyKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [rulesDirty, setRulesDirty] = useState(false);
  const [careTopicsDirty, setCareTopicsDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState<AdoptionContentTab | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [deleteEstateId, setDeleteEstateId] = useState<string | null>(null);
  const [leaveProblem, setLeaveProblem] = useState<LeaveProblem | null>(null);
  const editorRef = useRef<AdoptionInstructionEditorHandle>(null);
  const reorderInFlight = useRef(false);
  const feeOrEstateDirty = feeDirtyIds.size > 0 || estateDirtyKeys.size > 0;
  const contentDirty = feeOrEstateDirty || rulesDirty || careTopicsDirty;
  const blocker = useBlocker({
    withResolver: true,
    disabled: !pageDirty && !contentDirty,
    enableBeforeUnload: pageDirty || contentDirty,
    shouldBlockFn: ({ current, next }) => current.pathname !== next.pathname,
  });
  // A cleared form (saved or cancelled) is no longer unsaved work for the leave guard.
  useEffect(() => {
    if (!ruleDraft) setRulesDirty(false);
  }, [ruleDraft]);
  useEffect(() => {
    if (!careTopicDraft) setCareTopicsDirty(false);
  }, [careTopicDraft]);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const search = useMemo(
    () =>
      buildAdoptionInformationSearchParams({
        resource: activeTab === "page" ? "fees" : activeTab,
        q: query,
        page,
        pageSize: 50,
      }).toString(),
    [activeTab, page, query],
  );
  const informationQuery = useQuery({
    enabled: activeTab === "fees" || activeTab === "estates",
    queryKey: [...ADOPTION_INFORMATION_QUERY_KEY, search],
    queryFn: () =>
      fetchAdminJson<AdminAdoptionInformationPage>("/api/admin/adoption-information?" + search),
  });
  const mutation = useMutation({
    mutationFn: async (operation: MutationInput) => {
      if (operation.action === "delete-estate") {
        return sendEstateDelete({ id: operation.id, reason: operation.reason }, language);
      }
      if (operation.action === "move-fees") {
        return fetchAdminJson<{ fees: AdoptionFee[] }>("/api/admin/adoption-information", {
          method: "POST",
          body: JSON.stringify({ resource: "fee", command: "reorder", input: operation.input }),
        });
      }
      if (operation.action === "fee-content") {
        return fetchAdminJson<{ fee: AdoptionFee }>("/api/admin/adoption-information", {
          method: "POST",
          body: JSON.stringify({ resource: "fee", command: "content", input: operation.input }),
        });
      }
      return fetchAdminJson<{ estate: DogFriendlyEstate }>("/api/admin/adoption-information", {
        method: "POST",
        body: JSON.stringify({
          resource: "estate",
          command:
            operation.action === "create-estate"
              ? "create"
              : operation.action === "update-estate"
                ? "update"
                : "publication",
          input: operation.input,
        }),
      });
    },
    onSuccess: () => invalidateAdoptionInformationQueries(queryClient),
    onError: (_error, operation) => {
      if (
        operation.action === "update-estate" ||
        operation.action === "publish-estate" ||
        operation.action === "move-fees" ||
        operation.action === "fee-content"
      )
        return invalidateAdoptionInformationQueries(queryClient);
    },
  });

  const switchTab = (tab: AdoptionContentTab) => {
    // The fee and estate editors mounted on the old tab are discarded with it.
    setFeeDirtyIds(new Set());
    setEstateDirtyKeys(new Set());
    setActiveTab(tab);
    setQuery("");
    setPage(1);
  };
  const handleTabChange = (tab: AdoptionContentTab) => {
    if (tab === activeTab) return;
    // The page-content tab can save before leaving; a fee or estate edit can only be kept by
    // cancelling, or discarded knowingly.
    if (pageDirty || feeOrEstateDirty) {
      setLeaveProblem(null);
      setPendingTab(tab);
      return;
    }
    switchTab(tab);
  };
  const cancelLeave = () => {
    if (leaving) return;
    setPendingTab(null);
    setLeaveProblem(null);
    if (blocker.status === "blocked") blocker.reset();
  };
  const completeLeave = () => {
    if (blocker.status === "blocked") blocker.proceed();
    else if (pendingTab) switchTab(pendingTab);
    setPendingTab(null);
    setLeaveProblem(null);
  };
  const decideLeave = async (decision: "save" | "discard" | "cancel") => {
    if (decision === "cancel") return cancelLeave();
    if (decision === "discard") return completeLeave();
    if (leaving) return;
    setLeaving(true);
    try {
      if (await editorRef.current?.saveDraft()) completeLeave();
      else setLeaveProblem({ code: "not_saved_check_draft" });
    } catch (error) {
      setLeaveProblem({ code: "not_saved", cause: error });
    } finally {
      setLeaving(false);
    }
  };
  const pageContentUnsaved = pageDirty;
  const otherTabsUnsaved = contentDirty && !pageDirty;
  const contentProblem = otherTabsUnsaved || (pageDirty && contentDirty);
  const leaveTitle = pageContentUnsaved ? copy.leave.title : copy.unsaved.title;
  const leaveDescription = pageContentUnsaved
    ? contentProblem
      ? copy.leave.description + " " + copy.unsaved.leaveConsequence
      : copy.leave.description
    : pendingTab !== null
      ? copy.unsaved.tabConsequence
      : copy.unsaved.leaveConsequence;
  const leaveDialog = (
    <AlertDialog
      open={pendingTab !== null || blocker.status === "blocked"}
      onOpenChange={(open) => {
        if (!open) cancelLeave();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{leaveTitle}</AlertDialogTitle>
          <AlertDialogDescription>{leaveDescription}</AlertDialogDescription>
        </AlertDialogHeader>
        {leaveProblem && (
          <p role="alert">
            {adminErrorMessage(leaveProblem.cause, language) ??
              copy.leave.problems[leaveProblem.code]}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={leaving} onClick={() => cancelLeave()}>
            {pageContentUnsaved ? copy.leave.cancel : copy.unsaved.keep}
          </AlertDialogCancel>
          <Button
            variant="outline"
            type="button"
            disabled={leaving}
            onClick={() => void decideLeave("discard")}
          >
            {pageContentUnsaved ? copy.leave.discard : copy.unsaved.discard}
          </Button>
          {pageContentUnsaved && !contentProblem ? (
            <Button type="button" disabled={leaving} onClick={() => void decideLeave("save")}>
              {copy.leave.save}
            </Button>
          ) : null}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  if (activeTab === "page") {
    return (
      <div>
        {/* This tab's editor has no heading of its own; the other tabs head their page. */}
        <div className="px-6 pt-6">
          <h1 className="text-2xl font-bold text-[var(--color-panel)]">{copy.title}</h1>
        </div>
        <AdoptionContentTabs activeTab={activeTab} onTabChange={handleTabChange} />
        <AdoptionInstructionsManagement onDirtyChange={setPageDirty} editorRef={editorRef} />
        {leaveDialog}
      </div>
    );
  }

  if (activeTab === "rules") {
    return (
      <>
        <AdoptionRulesManagement
          activeTab={activeTab}
          onTabChange={handleTabChange}
          draft={ruleDraft}
          onDraftChange={setRuleDraft}
          onDirtyChange={setRulesDirty}
        />
        {leaveDialog}
      </>
    );
  }
  if (activeTab === "careTopics") {
    return (
      <>
        <CareTopicsManagement
          activeTab={activeTab}
          onTabChange={handleTabChange}
          draft={careTopicDraft}
          onDraftChange={setCareTopicDraft}
          onDirtyChange={setCareTopicsDirty}
        />
        {leaveDialog}
      </>
    );
  }

  // Irreversible and triggered from an inline row button; name the estate so the operator can
  // confirm they hit the row they meant.
  const estateToDelete = informationQuery.data?.items.find((item) => item.id === deleteEstateId);
  const estateLabel =
    estateToDelete && "estateName" in estateToDelete
      ? (estateToDelete as { estateName?: string }).estateName
      : null;

  return (
    <>
      {/* required-reason: estate.delete */}
      <ConfirmActionDialog
        open={deleteEstateId !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteEstateId(null);
        }}
        title={copy.estates.delete}
        consequence={copy.estates.confirmDelete(estateLabel ?? copy.estates.thisEstate)}
        confirmLabel={copy.estates.delete}
        destructive
        reason={requiredReasonDialog}
        onConfirm={async (reason) => {
          const request = estateDeleteRequest(deleteEstateId, reason);
          if (request) await mutation.mutateAsync({ action: "delete-estate", ...request });
        }}
      />
      <AdoptionInformationManagementView
        activeTab={activeTab}
        data={informationQuery.data}
        loading={informationQuery.isLoading}
        loadFailure={
          informationQuery.error
            ? {
                error: informationQuery.error,
                heading: adminErrorMessage(informationQuery.error, language),
                onRetry: () => void informationQuery.refetch(),
              }
            : null
        }
        // A failed delete is shown inside its confirm dialog, not twice.
        error={
          mutation.variables?.action === "delete-estate"
            ? null
            : adminErrorMessage(mutation.error, language)
        }
        query={query}
        page={page}
        pending={mutation.isPending}
        onTabChange={handleTabChange}
        onQueryChange={(value) => {
          setQuery(value);
          setPage(1);
        }}
        onPageChange={setPage}
        onSaveFee={async (input) =>
          ((await mutation.mutateAsync({ action: "fee-content", input })) as { fee: AdoptionFee })
            .fee
        }
        onMoveFee={(input, direction) => {
          if (mutation.isPending || reorderInFlight.current) return;
          const pair = moveFeeWithinSpecies(
            informationQuery.data?.items ?? [],
            input.id,
            direction,
          );
          if (pair.length !== 2 || !pair[0] || !pair[1]) return;
          reorderInFlight.current = true;
          void mutation
            .mutateAsync({
              action: "move-fees",
              input: {
                firstId: pair[0].id,
                secondId: pair[1].id,
                expectedVersions: { first: pair[0].version, second: pair[1].version },
              },
            })
            .catch(() => undefined)
            .finally(() => {
              reorderInFlight.current = false;
            });
        }}
        onCreateEstate={async (input) =>
          (
            (await mutation.mutateAsync({ action: "create-estate", input })) as {
              estate: DogFriendlyEstate;
            }
          ).estate
        }
        onUpdateEstate={async (input) =>
          (
            (await mutation.mutateAsync({ action: "update-estate", input })) as {
              estate: DogFriendlyEstate;
            }
          ).estate
        }
        onSetEstatePublication={async (input) =>
          (
            (await mutation.mutateAsync({ action: "publish-estate", input })) as {
              estate: DogFriendlyEstate;
            }
          ).estate
        }
        onDeleteEstate={setDeleteEstateId}
        onFeeDirtyChange={(id, dirty) =>
          setFeeDirtyIds((current) => withDirtyKey(current, id, dirty))
        }
        onEstateDirtyChange={(key, dirty) =>
          setEstateDirtyKeys((current) => withDirtyKey(current, key, dirty))
        }
      />
      {leaveDialog}
    </>
  );
}

type ViewProps = {
  activeTab: AdoptionContentTab;
  data?: AdminAdoptionInformationPage;
  loading?: boolean;
  /** The fees or estates failed to load. Shown instead of the lists. */
  loadFailure?: ViewLoadFailure | null;
  /** A refusal or failure of a save. */
  error?: string | null;
  query: string;
  page?: number;
  pending?: boolean;
  onTabChange?: (tab: AdoptionContentTab) => void;
  onQueryChange?: (value: string) => void;
  onPageChange?: (page: number) => void;
  onSaveFee?: (input: UpdateFeeContentInput) => Promise<AdoptionFee>;
  onMoveFee?: (fee: AdoptionFee, direction: -1 | 1) => void;
  onCreateEstate?: (input: CreateEstateInput) => Promise<DogFriendlyEstate>;
  onUpdateEstate?: (input: UpdateEstateInput) => Promise<DogFriendlyEstate>;
  onSetEstatePublication?: (input: SetEstatePublicationInput) => Promise<DogFriendlyEstate>;
  onDeleteEstate?: (id: string) => void;
  /** Reports a fee editor's unsaved state to the runtime, which guards tab switches and leaving. */
  onFeeDirtyChange?: (id: string, dirty: boolean) => void;
  /** Reports an estate editor's unsaved state; the create form uses the key `new`. */
  onEstateDirtyChange?: (key: string, dirty: boolean) => void;
};

export function AdoptionInformationManagementView({
  activeTab,
  data,
  loading = false,
  loadFailure = null,
  error,
  query,
  page = 1,
  pending = false,
  onTabChange,
  onQueryChange,
  onPageChange,
  onSaveFee,
  onMoveFee,
  onCreateEstate,
  onUpdateEstate,
  onSetEstatePublication,
  onDeleteEstate,
  onFeeDirtyChange,
  onEstateDirtyChange,
}: ViewProps) {
  const copy = useAdminCopy(adoptionInformationCopy);
  const fees = data?.items.filter(isFee) ?? [];
  const estates = data?.items.filter(isEstate) ?? [];

  return (
    <div className="space-y-6 p-6">
      <div>
        <p className="text-sm font-semibold text-[var(--color-primary)]">{copy.eyebrow}</p>
        <h1 className="mt-1 text-2xl font-bold text-[var(--color-panel)]">{copy.title}</h1>
        <p className="text-sm text-[var(--color-text-muted)]">{copy.intro}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a
            href="/admin/content/adoption-guides"
            className="inline-flex rounded-md border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-panel)]"
          >
            {copy.guideReleases}
          </a>
          <a
            href="/admin/content/adoption-impact"
            className="inline-flex rounded-md border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-panel)]"
          >
            {copy.adoptionImpact}
          </a>
        </div>
      </div>

      <AdoptionContentTabs activeTab={activeTab} onTabChange={(tab) => onTabChange?.(tab)} />

      {activeTab === "estates" ? (
        <label className="block max-w-xl space-y-1 text-sm font-semibold">
          <span className="inline-flex items-center gap-2">
            <Search className="h-4 w-4" /> {copy.searchEstates}
          </span>
          <input
            value={query}
            onChange={(event) => onQueryChange?.(event.target.value)}
            maxLength={180}
            className={inputClass}
            placeholder={copy.searchPlaceholder}
          />
        </label>
      ) : null}

      {loadFailure ? (
        <LoadFailure
          error={loadFailure.error}
          onRetry={loadFailure.onRetry}
          title={loadFailure.heading ?? undefined}
        />
      ) : null}
      {error ? (
        <p role="alert" className="text-sm font-semibold text-[var(--color-error)]">
          {error}
        </p>
      ) : null}
      {loading ? <p aria-live="polite">{copy.loading}</p> : null}

      {!loading && !loadFailure && activeTab === "fees" ? (
        <section className="space-y-6" aria-label={copy.fees.section}>
          {(["dog", "cat"] as const).map((animalType) => (
            <div key={animalType} className="space-y-3">
              <h2 className="text-lg font-bold">
                {animalType === "dog" ? copy.fees.dogs : copy.fees.cats}
              </h2>
              {fees.filter((fee) => fee.animalType === animalType).length ? (
                fees
                  .filter((fee) => fee.animalType === animalType)
                  .map((fee) => (
                    <FeeEditor
                      key={fee.id}
                      fee={fee}
                      pending={pending}
                      onSave={onSaveFee}
                      onMove={onMoveFee}
                      onDirtyChange={
                        onFeeDirtyChange ? (dirty) => onFeeDirtyChange(fee.id, dirty) : undefined
                      }
                    />
                  ))
              ) : (
                <p className="text-sm text-[var(--color-text-muted)]">{copy.fees.empty}</p>
              )}
            </div>
          ))}
        </section>
      ) : null}

      {!loading && !loadFailure && activeTab === "estates" ? (
        <section className="space-y-4" aria-label={copy.estates.section}>
          <EstateEditor
            pending={pending}
            onCreate={onCreateEstate}
            onDirtyChange={
              onEstateDirtyChange ? (dirty) => onEstateDirtyChange("new", dirty) : undefined
            }
          />
          {estates.length ? (
            estates.map((estate) => (
              <EstateEditor
                key={estate.id}
                estate={estate}
                pending={pending}
                onUpdate={onUpdateEstate}
                onPublication={onSetEstatePublication}
                onDelete={onDeleteEstate}
                onDirtyChange={
                  onEstateDirtyChange ? (dirty) => onEstateDirtyChange(estate.id, dirty) : undefined
                }
              />
            ))
          ) : (
            <p className="text-sm text-[var(--color-text-muted)]">{copy.estates.empty}</p>
          )}
        </section>
      ) : null}

      {activeTab === "estates" && onPageChange ? (
        <TablePager
          page={page}
          pageSize={50}
          total={data?.total}
          onPageChange={onPageChange}
          label={copy.estates.pager}
          failed={Boolean(error || loadFailure)}
        />
      ) : null}
    </div>
  );
}

export function FeeEditor({
  fee,
  pending,
  onSave,
  onMove,
  onDirtyChange,
}: {
  fee: AdoptionFee;
  pending: boolean;
  onSave?: (input: UpdateFeeContentInput) => Promise<AdoptionFee>;
  onMove?: (fee: AdoptionFee, direction: -1 | 1) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const copy = useAdminCopy(adoptionInformationCopy).fees;
  const [draft, setDraft] = useState(fee);
  const [conflict, setConflict] = useState(false);
  // Derived, so changing a value and typing the saved value back is clean again: the Save button
  // and the row's move buttons follow the actual difference, and no unchanged update is sent.
  const [baseline, setBaseline] = useState(fee);
  const dirty = feeDraftDirty(draft, baseline);
  useEffect(() => {
    if (fee.version < baseline.version) return;
    if (dirty && fee.version !== baseline.version) {
      setConflict(true);
      return;
    }
    if (!dirty) {
      setBaseline(fee);
      setDraft(fee);
      setConflict(false);
    }
  }, [fee, dirty, baseline.version]);
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  const save = async () => {
    if (!onSave || pending || conflict || !dirty) return;
    try {
      const canonical = await onSave({
        id: fee.id,
        expectedVersion: baseline.version,
        itemName: draft.itemName,
        priceHkd: draft.priceHkd,
      });
      setBaseline(canonical);
      setDraft(canonical);
      setConflict(false);
    } catch (error) {
      if (error instanceof Error && error.message.includes("Fee version or order conflict"))
        setConflict(true);
    }
  };
  return (
    <div className="space-y-2">
      {conflict ? (
        <p role="alert" className="text-sm text-[var(--color-error)]">
          {copy.conflict}
          {fee.version <= baseline.version ? copy.hintSeparator + copy.staleHint : null}
          <button
            type="button"
            className="ml-2"
            disabled={fee.version <= baseline.version}
            onClick={() => {
              setBaseline(fee);
              setDraft(fee);
              setConflict(false);
            }}
          >
            {copy.loadLatest}
          </button>
        </p>
      ) : null}
      <div className="grid gap-2 md:grid-cols-[1fr_12rem_auto]">
        <input
          aria-label={copy.itemLabel}
          value={draft.itemName}
          onChange={(event) => {
            setDraft({ ...draft, itemName: event.target.value });
          }}
          className={inputClass}
        />
        <input
          aria-label={copy.priceLabel}
          value={draft.priceHkd}
          onChange={(event) => {
            setDraft({ ...draft, priceHkd: event.target.value });
          }}
          className={inputClass}
        />
        <div className="flex gap-2">
          <Button
            variant="outline"
            type="button"
            aria-label={copy.moveUp}
            disabled={pending || dirty || conflict}
            onClick={() => onMove?.(draft, -1)}
          >
            <ChevronUp className="h-4 w-4" /> {copy.moveUp}
          </Button>
          <Button
            variant="outline"
            type="button"
            aria-label={copy.moveDown}
            disabled={pending || dirty || conflict}
            onClick={() => onMove?.(draft, 1)}
          >
            <ChevronDown className="h-4 w-4" /> {copy.moveDown}
          </Button>
          <Button
            type="button"
            disabled={pending || conflict || !dirty}
            onClick={() => void save()}
          >
            {copy.save}
          </Button>
        </div>
      </div>
      {dirty ? (
        <p role="status" className="text-sm text-[var(--color-warning)]">
          {copy.unsavedHint}
        </p>
      ) : null}
    </div>
  );
}

function estateFields(estate: DogFriendlyEstate): EstateContentFields {
  return {
    estateName: estate.estateName,
    district: estate.district,
    notes: estate.notes,
    sortOrder: estate.sortOrder,
  };
}

export function EstateEditor({
  estate,
  pending,
  onCreate,
  onUpdate,
  onPublication,
  onDelete,
  onDirtyChange,
}: {
  estate?: DogFriendlyEstate;
  pending: boolean;
  onCreate?: (input: CreateEstateInput) => Promise<DogFriendlyEstate>;
  onUpdate?: (input: UpdateEstateInput) => Promise<DogFriendlyEstate>;
  onPublication?: (input: SetEstatePublicationInput) => Promise<DogFriendlyEstate>;
  onDelete?: (id: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const copy = useAdminCopy(adoptionInformationCopy).estates;
  const [createId, setCreateId] = useState(() => crypto.randomUUID());
  const [draft, setDraft] = useState<EstateContentFields>(
    estate ? estateFields(estate) : NEW_ESTATE_FIELDS,
  );
  const [conflict, setConflict] = useState(false);
  const [baseline, setBaseline] = useState(estate);
  const version = baseline?.version ?? 0;
  const published = baseline?.isPublished ?? false;
  // Derived, so a no-op save cannot write and a tab switch only asks when work would be lost.
  const dirty = estateDraftDirty(draft, baseline ?? null);

  useEffect(() => {
    if (!estate || estate.version < version) return;
    if (dirty && estate.version !== version) {
      setConflict(true);
      return;
    }
    if (!dirty) {
      setBaseline(estate);
      setDraft(estateFields(estate));
      setConflict(false);
    }
  }, [estate, dirty, version]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  const acceptCanonical = (saved: DogFriendlyEstate) => {
    setBaseline(saved);
    setDraft(estateFields(saved));
    setConflict(false);
  };

  const save = async () => {
    if (pending || conflict || !dirty) return;
    try {
      if (estate) {
        if (!onUpdate) return;
        acceptCanonical(await onUpdate({ id: estate.id, expectedVersion: version, fields: draft }));
      } else {
        if (!onCreate) return;
        await onCreate({ id: createId, ...draft });
        setCreateId(crypto.randomUUID());
        setDraft(NEW_ESTATE_FIELDS);
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("Estate version conflict"))
        setConflict(true);
    }
  };

  const togglePublication = async () => {
    if (!estate || !onPublication || pending || dirty || conflict) return;
    try {
      acceptCanonical(
        await onPublication({
          id: estate.id,
          expectedVersion: version,
          isPublished: !published,
        }),
      );
    } catch (error) {
      if (error instanceof Error && error.message.includes("Estate version conflict"))
        setConflict(true);
    }
  };

  return (
    <div className="space-y-2 border-b border-[var(--color-border)] pb-4">
      <h2 className="font-bold">{estate ? copy.editHeading : copy.addHeading}</h2>
      {conflict && estate ? (
        <p role="alert" className="text-sm text-[var(--color-error)]">
          {copy.conflict}
          {estate.version <= version ? copy.hintSeparator + copy.staleHint : null}
          <button
            type="button"
            className="ml-2"
            disabled={estate.version <= version}
            onClick={() => {
              setBaseline(estate);
              setDraft(estateFields(estate));
              setConflict(false);
            }}
          >
            {copy.loadLatest}
          </button>
        </p>
      ) : null}
      <div className="grid gap-2 md:grid-cols-3">
        <input
          aria-label={copy.nameLabel}
          value={draft.estateName}
          onChange={(event) => {
            setDraft({ ...draft, estateName: event.target.value });
          }}
          className={inputClass}
          placeholder={copy.nameLabel}
        />
        <input
          aria-label={copy.districtLabel}
          value={draft.district}
          onChange={(event) => {
            setDraft({ ...draft, district: event.target.value });
          }}
          className={inputClass}
          placeholder={copy.districtLabel}
        />
        <input
          aria-label={copy.notesLabel}
          value={draft.notes ?? ""}
          onChange={(event) => {
            setDraft({ ...draft, notes: event.target.value || null });
          }}
          className={inputClass}
          placeholder={copy.notesPlaceholder}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={
            pending || conflict || !dirty || !draft.estateName.trim() || !draft.district.trim()
          }
          onClick={() => void save()}
        >
          {estate ? (
            copy.save
          ) : (
            <>
              <Plus className="inline h-4 w-4" /> {copy.add}
            </>
          )}
        </Button>
        {estate ? (
          <>
            <Button
              variant="outline"
              type="button"
              disabled={pending || dirty || conflict}
              onClick={() => void togglePublication()}
            >
              {published ? copy.unpublish : copy.publish}
            </Button>
            <Button
              variant="outline"
              type="button"
              disabled={pending}
              onClick={() => onDelete?.(estate.id)}
            >
              <Trash2 className="inline h-4 w-4" /> {copy.delete}
            </Button>
          </>
        ) : null}
      </div>
      {dirty ? (
        <p role="status" className="text-sm text-[var(--color-warning)]">
          {copy.unsavedHint}
        </p>
      ) : null}
    </div>
  );
}

function isFee(
  item: AdoptionFee | DogFriendlyEstate | AdoptionRuleContent | CareTopic,
): item is AdoptionFee {
  return "itemName" in item;
}

function isEstate(
  item: AdoptionFee | DogFriendlyEstate | AdoptionRuleContent | CareTopic,
): item is DogFriendlyEstate {
  return "estateName" in item;
}

export function moveFeeWithinSpecies(
  items: Array<AdoptionFee | DogFriendlyEstate | AdoptionRuleContent | CareTopic>,
  id: string,
  direction: -1 | 1,
) {
  const current = items.find((item): item is AdoptionFee => isFee(item) && item.id === id);
  if (!current) return [];
  const scoped = items
    .filter((item): item is AdoptionFee => isFee(item) && item.animalType === current.animalType)
    .sort((left, right) => left.sortOrder - right.sortOrder);
  const index = scoped.findIndex((fee) => fee.id === id);
  const target = scoped[index + direction];
  if (!target) return [];
  return [
    { ...current, sortOrder: target.sortOrder },
    { ...target, sortOrder: current.sortOrder },
  ];
}

const inputClass =
  "w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm";
