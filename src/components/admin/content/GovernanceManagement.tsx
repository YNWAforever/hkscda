import { Button } from "@/components/ui/button";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchAdminJson } from "../../../lib/admin/http";
import { isRevisionConflict } from "../../../lib/admin/revisionConflict";
import type { BoardMember, BoardMemberInput } from "../../../lib/governance/types";
import { ConfirmActionDialog } from "../ConfirmActionDialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../ui/alert-dialog";
import { requiredReasonDialog } from "../confirmActionState";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy } from "../i18n/copy";
import { LoadFailure } from "../LoadFailure";
import { governanceCopy } from "./governanceCopy";
import {
  boardMemberDeactivateRequest,
  sendBoardMemberDeactivate,
  type BoardMemberDeactivateRequest,
} from "./governanceDeactivate";
import { boardMemberDraftChanged, draftFromMember, type BoardMemberDraft } from "./governanceDraft";
import { useLeaveConfirm } from "../useLeaveConfirm";

export type { BoardMemberDraft } from "./governanceDraft";

export const ADMIN_GOVERNANCE_QUERY_KEY = ["admin-governance"] as const;

/** Mounted only while the member form is dirty, so a clean render needs no router context. */
function GovernanceDirtyGuard({ consequence }: { consequence: string }) {
  return useLeaveConfirm({ dirty: true, consequence });
}

export function toInput(draft: BoardMemberDraft): BoardMemberInput {
  return {
    ...(draft.id ? { id: draft.id } : {}),
    ...(draft.id && draft.revision !== undefined ? { expectedRevision: draft.revision } : {}),
    name: draft.name,
    roleTitle: draft.roleTitle,
    sortOrder: draft.sortOrder,
    effectiveDate: draft.effectiveDate,
  };
}

export function invalidateGovernanceQueries(client: {
  invalidateQueries(input: { queryKey: readonly string[] }): Promise<unknown>;
}) {
  return client.invalidateQueries({ queryKey: ADMIN_GOVERNANCE_QUERY_KEY });
}

export function GovernanceManagement() {
  const copy = useAdminCopy(governanceCopy);
  const { language } = useAdminLanguage();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<BoardMemberDraft | null>(null);
  const [draftBaseline, setDraftBaseline] = useState<BoardMemberDraft | null>(null);
  const [pendingReplace, setPendingReplace] = useState<BoardMemberDraft | null>(null);
  const [stepDownTarget, setStepDownTarget] = useState<string | null>(null);
  const draftDirty =
    draft !== null && draftBaseline !== null && boardMemberDraftChanged(draft, draftBaseline);
  // The router guard is mounted only while the form holds unsaved work: a clean screen (or a
  // render test with no router) does not need it.
  const leaveDialog = draftDirty ? (
    <GovernanceDirtyGuard consequence={copy.unsaved.consequence} />
  ) : null;

  const openDraft = (next: BoardMemberDraft) => {
    if (draftDirty) {
      setPendingReplace(next);
      return;
    }
    setDraft(next);
    setDraftBaseline(next);
  };

  const membersQuery = useQuery({
    queryKey: ADMIN_GOVERNANCE_QUERY_KEY,
    queryFn: () => fetchAdminJson<BoardMember[]>("/api/admin/governance"),
  });

  const upsertMutation = useMutation({
    mutationFn: (input: BoardMemberInput) =>
      fetchAdminJson<{ member: BoardMember }>("/api/admin/governance", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: (result) => {
      setDraft(null);
      setDraftBaseline(null);
      queryClient.setQueryData<BoardMember[]>(
        ADMIN_GOVERNANCE_QUERY_KEY,
        (current) =>
          current?.map((member) => (member.id === result.member.id ? result.member : member)) ??
          current,
      );
      return invalidateGovernanceQueries(queryClient);
    },
  });

  const upsertConflict = isRevisionConflict(upsertMutation.error);
  async function reloadLatestMember() {
    upsertMutation.reset();
    const result = await membersQuery.refetch();
    if (!draft?.id || !result.data) return;
    const fresh = result.data.find((member) => member.id === draft.id);
    if (fresh) {
      const next = draftFromMember(fresh);
      setDraft(next);
      setDraftBaseline(next);
    }
  }

  const deactivateMutation = useMutation({
    mutationFn: (request: BoardMemberDeactivateRequest) =>
      sendBoardMemberDeactivate(request, language),
    onSuccess: () => invalidateGovernanceQueries(queryClient),
  });

  const members = membersQuery.data ?? [];

  return (
    <div className="space-y-6">
      {/* required-reason: board_member.deactivate */}
      <ConfirmActionDialog
        open={stepDownTarget !== null}
        onOpenChange={(open) => {
          if (!open) setStepDownTarget(null);
        }}
        title={copy.table.stepDown}
        consequence={copy.stepDownConsequence}
        confirmLabel={copy.table.stepDown}
        destructive
        reason={requiredReasonDialog}
        onConfirm={async (reason) => {
          const request = boardMemberDeactivateRequest(stepDownTarget, reason);
          if (request) await deactivateMutation.mutateAsync(request);
        }}
      />
      {/* Opening another member or adding one replaces the form draft only after the operator
          chooses: keep editing, or discard and continue. */}
      <AlertDialog
        open={pendingReplace !== null}
        onOpenChange={(open) => {
          if (!open) setPendingReplace(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{copy.unsaved.title}</AlertDialogTitle>
            <AlertDialogDescription>{copy.unsaved.replaceConsequence}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPendingReplace(null)}>
              {copy.unsaved.keep}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!pendingReplace) return;
                setDraft(pendingReplace);
                setDraftBaseline(pendingReplace);
                setPendingReplace(null);
              }}
            >
              {copy.unsaved.discard}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {leaveDialog}
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">{copy.title}</h1>
        <button
          type="button"
          className="btn-primary min-h-11 px-4"
          onClick={() => openDraft(draftFromMember())}
        >
          {copy.add}
        </button>
      </div>

      {membersQuery.isLoading ? (
        <p className="text-sm text-[var(--color-text-muted)]">{copy.loading}</p>
      ) : null}
      {membersQuery.isError ? (
        <LoadFailure
          error={membersQuery.error}
          onRetry={() => void membersQuery.refetch()}
          title={copy.loadFailed}
        />
      ) : null}

      {!membersQuery.isLoading && !membersQuery.isError ? (
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="py-2">{copy.table.name}</th>
              <th className="py-2">{copy.table.position}</th>
              <th className="py-2">{copy.table.sortOrder}</th>
              <th className="py-2">{copy.table.effectiveDate}</th>
              <th className="py-2">{copy.table.status}</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {members.map((member) => (
              <tr key={member.id} className="border-b">
                <td className="py-2">{member.name}</td>
                <td className="py-2">{member.roleTitle}</td>
                <td className="py-2">{member.sortOrder}</td>
                <td className="py-2">{copy.table.date(member.effectiveDate)}</td>
                <td className="py-2">
                  {member.isActive ? copy.table.inOffice : copy.table.steppedDown}
                </td>
                <td className="py-2">
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      type="button"
                      onClick={() => openDraft(draftFromMember(member))}
                    >
                      {copy.table.edit}
                    </Button>
                    {member.isActive ? (
                      <Button
                        variant="outline"
                        type="button"
                        onClick={() => setStepDownTarget(member.id)}
                        disabled={deactivateMutation.isPending}
                      >
                        {copy.table.stepDown}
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
        <BoardMemberForm
          draft={draft}
          onDraftChange={setDraft}
          onSubmit={() => upsertMutation.mutate(toInput(draft))}
          onCancel={() => {
            setDraft(null);
            setDraftBaseline(null);
          }}
          pending={upsertMutation.isPending}
          failed={upsertMutation.isError}
          conflict={upsertConflict}
          onReloadLatest={() => void reloadLatestMember()}
        />
      ) : null}
    </div>
  );
}

export function BoardMemberForm({
  draft,
  onDraftChange,
  onSubmit,
  onCancel,
  pending,
  failed,
  conflict = false,
  onReloadLatest,
}: {
  draft: BoardMemberDraft;
  onDraftChange: (draft: BoardMemberDraft) => void;
  onSubmit: () => void;
  onCancel: () => void;
  pending: boolean;
  failed: boolean;
  conflict?: boolean;
  onReloadLatest?: () => void;
}) {
  const copy = useAdminCopy(governanceCopy).form;
  return (
    <form
      className="space-y-3 border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label className="block">
        {copy.name}
        <input
          className="mt-1 block w-full border px-3 py-2"
          value={draft.name}
          onChange={(event) => onDraftChange({ ...draft, name: event.target.value })}
          required
        />
      </label>
      <label className="block">
        {copy.position}
        <input
          className="mt-1 block w-full border px-3 py-2"
          value={draft.roleTitle}
          onChange={(event) => onDraftChange({ ...draft, roleTitle: event.target.value })}
          required
        />
      </label>
      <label className="block">
        {copy.sortOrder}
        <input
          type="number"
          className="mt-1 block w-full border px-3 py-2"
          value={draft.sortOrder}
          onChange={(event) => onDraftChange({ ...draft, sortOrder: Number(event.target.value) })}
        />
      </label>
      <label className="block">
        {copy.effectiveDate}
        <input
          type="date"
          className="mt-1 block w-full border px-3 py-2"
          value={draft.effectiveDate}
          onChange={(event) => onDraftChange({ ...draft, effectiveDate: event.target.value })}
          required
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
