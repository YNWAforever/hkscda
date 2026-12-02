import { Button } from "@/components/ui/button";
import { useEffect, useMemo, useRef, useState, type Ref } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchAdminJson } from "../../../lib/admin/http";
import { isRevisionConflict } from "../../../lib/admin/revisionConflict";
import { buildTesterFaqs } from "../../../lib/faq/answerTester";
import {
  FAQ_ANSWER_MAX_LENGTH,
  FAQ_CTA_OPTIONS,
  FAQ_QUESTION_MAX_LENGTH,
  faqCtaOptionLabel,
} from "../../../lib/faq/schemas";
import type { FaqCategory, FaqEntry, FaqEntryInput, FaqLanguage } from "../../../lib/faq/types";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy } from "../i18n/copy";
import { localizedText } from "../i18n/localizedText";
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
import { LoadFailure } from "../LoadFailure";
import { FaqAnswerTester } from "./FaqAnswerTester";
import { faqCopy } from "./faqCopy";
import {
  faqDeactivateRequest,
  sendFaqDeactivate,
  type FaqDeactivateRequest,
} from "./faqDeactivate";
import { FaqSearchGapsReport } from "./FaqSearchGapsReport";

export const ADMIN_FAQ_QUERY_KEY = ["admin-faq"] as const;

const CATEGORIES: readonly FaqCategory[] = [
  "sponsorship",
  "adoption",
  "tax_receipt",
  "donation",
  "contact",
];

export type FaqDraft = {
  id?: string;
  /** The revision the entry was loaded at; the save sends it as the optimistic fence. */
  revision?: number;
  category: FaqCategory;
  questionZh: string;
  questionEn: string;
  answerZh: string;
  answerEn: string;
  keywordsZh: string;
  keywordsEn: string;
  ctaKey: string;
  sensitive: boolean;
  sortOrder: number;
  isActive: boolean;
  /** Whether the entry was active when the form opened; undefined for a new entry. */
  initiallyActive?: boolean;
  /**
   * The form's signature when it opened (or when the latest version was reloaded). Kept only on
   * the client so switching to another question can warn before discarding unsaved edits; the
   * save request never sends it.
   */
  baselineSignature?: string;
};

function draftFromEntry(entry?: FaqEntry): FaqDraft {
  return {
    id: entry?.id,
    revision: entry?.revision,
    category: entry?.category ?? "sponsorship",
    questionZh: entry?.question["zh-HK"] ?? "",
    questionEn: entry?.question.en ?? "",
    answerZh: entry?.answer["zh-HK"] ?? "",
    answerEn: entry?.answer.en ?? "",
    keywordsZh: entry?.keywords["zh-HK"].join(", ") ?? "",
    keywordsEn: entry?.keywords.en.join(", ") ?? "",
    ctaKey: entry?.ctaKey ?? "",
    sensitive: entry?.sensitive ?? false,
    sortOrder: entry?.sortOrder ?? 0,
    isActive: entry?.isActive ?? true,
    initiallyActive: entry?.isActive,
  };
}

/** The text fields the form checks against the same limits the API validates. */
export type FaqTextField = "questionZh" | "questionEn" | "answerZh" | "answerEn";

export type FaqLimitIssue = { field: FaqTextField; maxLength: number; length: number };

const FAQ_TEXT_LIMITS: Record<FaqTextField, number> = {
  questionZh: FAQ_QUESTION_MAX_LENGTH,
  questionEn: FAQ_QUESTION_MAX_LENGTH,
  answerZh: FAQ_ANSWER_MAX_LENGTH,
  answerEn: FAQ_ANSWER_MAX_LENGTH,
};

/** The API trims before applying `max`, so the form measures the trimmed text too. */
function faqTextLength(value: string) {
  return value.trim().length;
}

/**
 * The fields over their limit, in form order. The form shows the field label, the limit and the
 * current length beside each one instead of sending the entry and only getting a generic 400.
 */
export function findFaqLimitIssues(draft: Pick<FaqDraft, FaqTextField>): FaqLimitIssue[] {
  return (Object.keys(FAQ_TEXT_LIMITS) as FaqTextField[])
    .map((field) => ({
      field,
      maxLength: FAQ_TEXT_LIMITS[field],
      length: faqTextLength(draft[field]),
    }))
    .filter((issue) => issue.length > issue.maxLength);
}

/** Everything the form shows, so whitespace-only edits are not treated as unsaved changes. */
export function faqDraftSignature(draft: FaqDraft): string {
  return JSON.stringify([
    draft.category,
    draft.questionZh.trim(),
    draft.questionEn.trim(),
    draft.answerZh.trim(),
    draft.answerEn.trim(),
    draft.keywordsZh.trim(),
    draft.keywordsEn.trim(),
    draft.ctaKey,
    draft.sensitive,
    draft.sortOrder,
    draft.isActive,
  ]);
}

export function isFaqDraftDirty(draft: FaqDraft): boolean {
  return (
    draft.baselineSignature !== undefined && faqDraftSignature(draft) !== draft.baselineSignature
  );
}

export function toInput(draft: FaqDraft): FaqEntryInput {
  return {
    ...(draft.id ? { id: draft.id } : {}),
    ...(draft.id && draft.revision !== undefined ? { expectedRevision: draft.revision } : {}),
    category: draft.category,
    questionZh: draft.questionZh,
    questionEn: draft.questionEn,
    answerZh: draft.answerZh,
    answerEn: draft.answerEn,
    keywordsZh: draft.keywordsZh
      .split(",")
      .map((keyword) => keyword.trim())
      .filter(Boolean),
    keywordsEn: draft.keywordsEn
      .split(",")
      .map((keyword) => keyword.trim())
      .filter(Boolean),
    ctaKey: draft.ctaKey || null,
    sensitive: draft.sensitive,
    sortOrder: draft.sortOrder,
    isActive: draft.isActive,
  };
}

export function invalidateFaqQueries(client: {
  invalidateQueries(input: { queryKey: readonly string[] }): Promise<unknown>;
}) {
  return client.invalidateQueries({ queryKey: ADMIN_FAQ_QUERY_KEY });
}

export function FaqManagement() {
  const common = useAdminCopy(faqCopy);
  const copy = common.list;
  const { language } = useAdminLanguage();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<FaqDraft | null>(null);
  // A form target requested while the open draft has unsaved text; it opens only after the staff
  // member chooses to discard the current edits.
  const [pendingDraft, setPendingDraft] = useState<FaqDraft | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<string | null>(null);
  // The draft form renders below the whole FAQ table, so opening it from a button
  // higher up the page would otherwise look like nothing happened. This counts
  // openings so the form is revealed on each one, including a second "add question from this"
  // click on a search-gap row while a draft is already open.
  const [draftOpenings, setDraftOpenings] = useState(0);
  const firstFieldRef = useRef<HTMLSelectElement>(null);

  function openDraft(next: FaqDraft) {
    setDraft({ ...next, baselineSignature: faqDraftSignature(next) });
    setDraftOpenings((count) => count + 1);
  }

  /** Opens another question, but only after the current one's unsaved edits are discarded. */
  function requestDraft(next: FaqDraft) {
    if (draft && isFaqDraftDirty(draft)) {
      setPendingDraft(next);
      return;
    }
    openDraft(next);
  }

  function discardCurrentDraft() {
    const next = pendingDraft;
    setPendingDraft(null);
    if (next) openDraft(next);
  }

  useEffect(() => {
    const field = firstFieldRef.current;
    if (draftOpenings === 0 || !field) return;
    field.scrollIntoView({ block: "center" });
    field.focus({ preventScroll: true });
  }, [draftOpenings]);

  // Held here, not in the tester, so the search-gap report can fill them in.
  const [testerQuery, setTesterQuery] = useState("");
  const [testerLanguage, setTesterLanguage] = useState<FaqLanguage>("zh-HK");

  const entriesQuery = useQuery({
    queryKey: ADMIN_FAQ_QUERY_KEY,
    queryFn: () => fetchAdminJson<FaqEntry[]>("/api/admin/faq"),
  });

  const upsertMutation = useMutation({
    mutationFn: (input: FaqEntryInput) =>
      fetchAdminJson<{ entry: FaqEntry }>("/api/admin/faq", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: (result) => {
      setDraft(null);
      setPendingDraft(null);
      // Keep the cached entry's new revision so reopening the form before the refetch lands does
      // not send the previous revision.
      queryClient.setQueryData<FaqEntry[]>(
        ADMIN_FAQ_QUERY_KEY,
        (current) =>
          current?.map((entry) => (entry.id === result.entry.id ? result.entry : entry)) ?? current,
      );
      return invalidateFaqQueries(queryClient);
    },
  });

  const upsertConflict = isRevisionConflict(upsertMutation.error);
  async function reloadLatestFaq() {
    upsertMutation.reset();
    const result = await entriesQuery.refetch();
    if (!draft?.id || !result.data) return;
    const fresh = result.data.find((entry) => entry.id === draft.id);
    if (fresh) {
      const freshDraft = draftFromEntry(fresh);
      setDraft({ ...freshDraft, baselineSignature: faqDraftSignature(freshDraft) });
    }
  }

  const deactivateMutation = useMutation({
    mutationFn: (request: FaqDeactivateRequest) => sendFaqDeactivate(request, language),
    onSuccess: () => invalidateFaqQueries(queryClient),
  });

  const entries = entriesQuery.data ?? [];
  const tester = useMemo(
    () => buildTesterFaqs(entriesQuery.data ?? [], draft ? toInput(draft) : null),
    [entriesQuery.data, draft],
  );

  return (
    <div className="space-y-6">
      {/* required-reason: faq.deactivate */}
      <ConfirmActionDialog
        open={deactivateTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeactivateTarget(null);
        }}
        title={copy.disable}
        consequence={copy.disableConsequence}
        confirmLabel={copy.disable}
        destructive
        reason={requiredReasonDialog}
        onConfirm={async (reason) => {
          const request = faqDeactivateRequest(deactivateTarget, reason);
          if (request) await deactivateMutation.mutateAsync(request);
        }}
      />
      <AlertDialog
        open={pendingDraft !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDraft(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{copy.discardUnsavedTitle}</AlertDialogTitle>
            <AlertDialogDescription>{copy.discardUnsavedDescription}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{copy.keepEditing}</AlertDialogCancel>
            <Button variant="outline" type="button" onClick={() => discardCurrentDraft()}>
              {copy.discardChanges}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">{copy.title}</h1>
        <button
          type="button"
          className="btn-primary min-h-11 px-4"
          onClick={() => requestDraft(draftFromEntry())}
        >
          {copy.add}
        </button>
      </div>

      {/* Fetches on its own, so it shows whatever state the FAQ list is in. */}
      <FaqSearchGapsReport
        onTest={(topic, language) => {
          setTesterQuery(topic);
          setTesterLanguage(language);
        }}
        onCreate={(topic, language) =>
          requestDraft({
            ...draftFromEntry(),
            [language === "en" ? "questionEn" : "questionZh"]: topic,
          })
        }
      />

      {entriesQuery.isLoading ? (
        <p className="text-sm text-[var(--color-text-muted)]">{copy.loading}</p>
      ) : null}
      {entriesQuery.isError ? (
        <LoadFailure
          error={entriesQuery.error}
          onRetry={() => void entriesQuery.refetch()}
          title={copy.loadFailed}
        />
      ) : null}

      {!entriesQuery.isLoading && !entriesQuery.isError ? (
        <FaqAnswerTester
          faqs={tester.faqs}
          draftHidden={tester.draftHidden}
          query={testerQuery}
          language={testerLanguage}
          onQueryChange={setTesterQuery}
          onLanguageChange={setTesterLanguage}
        />
      ) : null}

      {!entriesQuery.isLoading && !entriesQuery.isError ? (
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="py-2">{copy.category}</th>
              <th className="py-2">{copy.question}</th>
              <th className="py-2">{copy.sortOrder}</th>
              <th className="py-2">{copy.status}</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id} className="border-b">
                <td className="py-2">{common.categories[entry.category]}</td>
                <td className="py-2">
                  {localizedText(entry.question["zh-HK"], entry.question.en, language)}
                </td>
                <td className="py-2">{entry.sortOrder}</td>
                <td className="py-2">{entry.isActive ? copy.shown : copy.disabled}</td>
                <td className="py-2">
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      type="button"
                      onClick={() => requestDraft(draftFromEntry(entry))}
                    >
                      {copy.edit}
                    </Button>
                    {entry.isActive ? (
                      <Button
                        variant="outline"
                        type="button"
                        onClick={() => setDeactivateTarget(entry.id)}
                        disabled={deactivateMutation.isPending}
                      >
                        {copy.disable}
                      </Button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      {draft ? (
        <FaqEntryForm
          draft={draft}
          onDraftChange={setDraft}
          onSubmit={() => upsertMutation.mutate(toInput(draft))}
          onCancel={() => setDraft(null)}
          pending={upsertMutation.isPending}
          failed={upsertMutation.isError}
          conflict={upsertConflict}
          onReloadLatest={() => void reloadLatestFaq()}
          firstFieldRef={firstFieldRef}
        />
      ) : null}
    </div>
  );
}

export function FaqEntryForm({
  draft,
  onDraftChange,
  onSubmit,
  onCancel,
  pending,
  failed,
  conflict = false,
  onReloadLatest,
  firstFieldRef,
}: {
  draft: FaqDraft;
  onDraftChange: (draft: FaqDraft) => void;
  onSubmit: () => void;
  onCancel: () => void;
  pending: boolean;
  failed: boolean;
  conflict?: boolean;
  onReloadLatest?: () => void;
  firstFieldRef?: Ref<HTMLSelectElement>;
}) {
  const common = useAdminCopy(faqCopy);
  const copy = common.form;
  const { language } = useAdminLanguage();
  // Checked against the same limits the API validates, so the staff member sees the field, the
  // limit and the current length instead of a generic save failure after the round trip.
  const limitIssues = findFaqLimitIssues(draft);
  const limitIssueByField = new Map(limitIssues.map((issue) => [issue.field, issue]));
  const fieldRefs = useRef<
    Partial<Record<FaqTextField, HTMLInputElement | HTMLTextAreaElement | null>>
  >({});
  const fieldId = (field: FaqTextField, part: "hint" | "error") => `faq-${field}-${part}`;
  const describedBy = (field: FaqTextField) =>
    limitIssueByField.has(field)
      ? `${fieldId(field, "hint")} ${fieldId(field, "error")}`
      : fieldId(field, "hint");
  const limitHint = (field: FaqTextField) => (
    <p id={fieldId(field, "hint")} className="mt-1 text-sm text-[var(--color-text-muted)]">
      {copy.limitHint(FAQ_TEXT_LIMITS[field])}
    </p>
  );
  const limitMessage = (field: FaqTextField) => {
    const issue = limitIssueByField.get(field);
    if (!issue) return null;
    return (
      <p
        id={fieldId(field, "error")}
        role="alert"
        className="mt-1 text-sm text-[var(--color-error)]"
      >
        {copy.tooLong(copy[field], issue.maxLength, issue.length)}
      </p>
    );
  };
  return (
    <form
      className="space-y-3 border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const firstIssue = limitIssues[0];
        if (firstIssue) {
          fieldRefs.current[firstIssue.field]?.focus();
          return;
        }
        onSubmit();
      }}
    >
      <label className="block">
        {copy.category}
        <select
          ref={firstFieldRef}
          className="mt-1 block w-full border px-3 py-2"
          value={draft.category}
          onChange={(event) =>
            onDraftChange({ ...draft, category: event.target.value as FaqCategory })
          }
        >
          {CATEGORIES.map((value) => (
            <option key={value} value={value}>
              {common.categories[value]}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        {copy.questionZh}
        <input
          ref={(element) => {
            fieldRefs.current.questionZh = element;
          }}
          id="faq-questionZh"
          aria-invalid={limitIssueByField.has("questionZh")}
          aria-describedby={describedBy("questionZh")}
          className="mt-1 block w-full border px-3 py-2"
          value={draft.questionZh}
          onChange={(event) => onDraftChange({ ...draft, questionZh: event.target.value })}
          required
        />
        {limitHint("questionZh")}
        {limitMessage("questionZh")}
      </label>
      <label className="block">
        {copy.questionEn}
        <input
          ref={(element) => {
            fieldRefs.current.questionEn = element;
          }}
          id="faq-questionEn"
          aria-invalid={limitIssueByField.has("questionEn")}
          aria-describedby={describedBy("questionEn")}
          className="mt-1 block w-full border px-3 py-2"
          value={draft.questionEn}
          onChange={(event) => onDraftChange({ ...draft, questionEn: event.target.value })}
          required
        />
        {limitHint("questionEn")}
        {limitMessage("questionEn")}
      </label>
      <label className="block">
        {copy.answerZh}
        <textarea
          ref={(element) => {
            fieldRefs.current.answerZh = element;
          }}
          id="faq-answerZh"
          aria-invalid={limitIssueByField.has("answerZh")}
          aria-describedby={describedBy("answerZh")}
          className="mt-1 block w-full border px-3 py-2"
          value={draft.answerZh}
          onChange={(event) => onDraftChange({ ...draft, answerZh: event.target.value })}
          required
        />
        {limitHint("answerZh")}
        {limitMessage("answerZh")}
      </label>
      <label className="block">
        {copy.answerEn}
        <textarea
          ref={(element) => {
            fieldRefs.current.answerEn = element;
          }}
          id="faq-answerEn"
          aria-invalid={limitIssueByField.has("answerEn")}
          aria-describedby={describedBy("answerEn")}
          className="mt-1 block w-full border px-3 py-2"
          value={draft.answerEn}
          onChange={(event) => onDraftChange({ ...draft, answerEn: event.target.value })}
          required
        />
        {limitHint("answerEn")}
        {limitMessage("answerEn")}
      </label>
      <label className="block">
        {copy.keywordsZh}
        <input
          className="mt-1 block w-full border px-3 py-2"
          value={draft.keywordsZh}
          onChange={(event) => onDraftChange({ ...draft, keywordsZh: event.target.value })}
        />
      </label>
      <label className="block">
        {copy.keywordsEn}
        <input
          className="mt-1 block w-full border px-3 py-2"
          value={draft.keywordsEn}
          onChange={(event) => onDraftChange({ ...draft, keywordsEn: event.target.value })}
        />
      </label>
      <label className="block">
        {copy.cta}
        <select
          className="mt-1 block w-full border px-3 py-2"
          value={draft.ctaKey}
          onChange={(event) => onDraftChange({ ...draft, ctaKey: event.target.value })}
        >
          <option value="">{copy.noCta}</option>
          {FAQ_CTA_OPTIONS.map((option) => (
            <option key={option.key} value={option.key}>
              {faqCtaOptionLabel(option, language)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={draft.sensitive}
          onChange={(event) => onDraftChange({ ...draft, sensitive: event.target.checked })}
        />
        {copy.sensitive}
      </label>
      {/* An active entry is hidden through the reasoned deactivate action, not this form
          (BUG-07). New entries and hidden ones keep the checkbox: it is the only way to put a
          hidden entry back on /help. */}
      {draft.id && draft.initiallyActive !== false ? null : (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={draft.isActive}
            onChange={(event) => onDraftChange({ ...draft, isActive: event.target.checked })}
          />
          {copy.isActive}
        </label>
      )}
      <label className="block">
        {copy.sortOrder}
        <input
          type="number"
          className="mt-1 block w-full border px-3 py-2"
          value={draft.sortOrder}
          onChange={(event) => onDraftChange({ ...draft, sortOrder: Number(event.target.value) })}
        />
      </label>
      {conflict ? (
        <div role="alert" className="space-y-2 border border-[var(--color-warning)] p-3">
          <p className="text-sm font-semibold text-[var(--color-warning)]">
            {copy.revisionConflict}
          </p>
          <button
            type="button"
            className="btn-secondary min-h-11 px-4"
            onClick={() => onReloadLatest?.()}
          >
            {copy.reloadLatest}
          </button>
        </div>
      ) : failed ? (
        <p role="alert" className="text-sm text-[var(--color-error)]">
          {copy.saveFailed}
        </p>
      ) : null}
      <div className="flex gap-3">
        <button type="submit" className="btn-primary min-h-11 px-4" disabled={pending}>
          {copy.save}
        </button>
        <button type="button" className="btn-secondary min-h-11 px-4" onClick={onCancel}>
          {copy.cancel}
        </button>
      </div>
    </form>
  );
}
