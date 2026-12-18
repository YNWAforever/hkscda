import { useMutation } from "@tanstack/react-query";
import { Check, Pencil, Plus } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";

import type { AnimalMatchSummary, CoordinatorStatus } from "../../../lib/adoptions/types";
import { AdminApiError, adminErrorMessage } from "../../../lib/admin/session";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Label } from "../../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../../ui/table";
import { Textarea } from "../../ui/textarea";
import { statusDisplayName, useAdminPageCopy } from "../adminPageCopy";
import { StatusBadge } from "../StatusBadge";
import { useAdminCopy } from "../i18n/copy";
import { fetchCoordinatorJson } from "./api";
import { filterStatusesByCategory, formatFallback, isBeforeHomeVisit } from "./caseWorkflowLogic";
import { matchPanelCopy } from "./copy";
import { codedMatchErrorMessage, getDefaultMatchStatusId } from "./matchPanelLogic";
import { MatchableAnimalSelect } from "./MatchableAnimalSelect";
import { useMatchableAnimals } from "./matchableAnimals";
import { LoadFailure } from "../LoadFailure";

type MatchPanelProps = {
  caseId: string;
  matches: AnimalMatchSummary[];
  statuses: CoordinatorStatus[];
  /** The case's current status, so approving a match before the home visit is called out. */
  caseStatus?: CoordinatorStatus | null;
  /** A finalised case refuses new matches on the server, so the form is not offered. */
  locked?: boolean;
  onChanged?: () => Promise<void> | void;
};

type CreateMatchResponse = {
  match: {
    id: string;
  };
};

type MatchRevisionVariables = {
  matchId: string;
  statusId: string;
  notes: string | null;
  expectedRevision: number;
};

export function MatchPanelAsyncError({ message }: { message: string }) {
  return (
    <div
      className="border-b border-[var(--color-border)] px-4 py-2 text-sm text-[var(--color-error)]"
      role="alert"
    >
      {message}
    </div>
  );
}

export function MatchPanel({
  caseId,
  matches,
  statuses,
  caseStatus,
  locked = false,
  onChanged,
}: MatchPanelProps) {
  const { language } = useAdminPageCopy();
  const copy = useAdminCopy(matchPanelCopy);
  const [animalId, setAnimalId] = useState("");
  const [statusId, setStatusId] = useState("");
  const [notes, setNotes] = useState("");
  const [editing, setEditing] = useState<{
    matchId: string;
    statusId: string;
    notes: string;
    expectedRevision: number;
  } | null>(null);
  const [savedMessage, setSavedMessage] = useState("");

  const matchStatuses = useMemo(() => filterStatusesByCategory(statuses, "match"), [statuses]);
  const approvedStatus = matchStatuses.find((status) => status.key === "approved") ?? null;

  const { error: animalsError, refetch: refetchAnimals } = useMatchableAnimals();

  useEffect(() => {
    if (statusId || matchStatuses.length === 0) return;
    const defaultStatusId = getDefaultMatchStatusId(matchStatuses);
    if (defaultStatusId) setStatusId(defaultStatusId);
  }, [matchStatuses, statusId]);

  const createMutation = useMutation<CreateMatchResponse, Error, void>({
    mutationFn: () =>
      fetchCoordinatorJson<CreateMatchResponse>(
        `/api/admin/adoptions/cases/${encodeURIComponent(caseId)}/matches`,
        {
          method: "POST",
          body: JSON.stringify({
            animalId,
            statusId,
            notes: notes.trim() || undefined,
          }),
        },
      ),
    onSuccess: async () => {
      setAnimalId("");
      setNotes("");
      await onChanged?.();
    },
    onError: (error) => {
      // The picker was stale: drop the archived choice and reload the matchable animals.
      if (codedMatchErrorMessage(error, copy)) {
        setAnimalId("");
        void refetchAnimals();
      }
    },
  });

  const updateMutation = useMutation<
    { match: { id: string; revision: number } },
    Error,
    MatchRevisionVariables
  >({
    mutationFn: (input) =>
      fetchCoordinatorJson<{ match: { id: string; revision: number } }>(
        `/api/admin/adoptions/cases/${encodeURIComponent(caseId)}/matches`,
        {
          method: "PATCH",
          body: JSON.stringify(input),
        },
      ),
    onSuccess: async () => {
      setEditing(null);
      setSavedMessage(copy.saved);
      await onChanged?.();
    },
    onError: (error) => {
      if (error instanceof AdminApiError && error.code === "match_conflict") {
        void onChanged?.();
      }
    },
  });

  const canCreate = Boolean(animalId && statusId) && !createMutation.isPending;
  const approvingEarly =
    matchStatuses.find((status) => status.id === statusId)?.key === "approved" &&
    isBeforeHomeVisit(caseStatus?.key);

  return (
    <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="flex min-h-14 items-center justify-between gap-3 border-b border-[var(--color-border)] px-4">
        <div>
          <h2 className="text-base font-semibold text-[var(--color-panel)]">{copy.title}</h2>
          <p className="text-xs text-[var(--color-text-muted)]">{copy.recorded(matches.length)}</p>
        </div>
      </div>

      {locked ? (
        <p className="border-b border-[var(--color-border)] px-4 py-3 text-sm text-[var(--color-text-muted)]">
          {copy.lockedFinalized}
        </p>
      ) : (
        <>
          {/* xl, not lg: beside the sidebar a 1024px window cannot fit these columns, and the add button was pushed off-screen. */}
          <div className="grid gap-4 border-b border-[var(--color-border)] p-4 xl:grid-cols-[minmax(220px,1fr)_220px_minmax(240px,1fr)_auto]">
            <div className="space-y-1.5">
              <Label htmlFor="match-animal">{copy.animal}</Label>
              <MatchableAnimalSelect id="match-animal" value={animalId} onChange={setAnimalId} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="match-status">{copy.matchStatus}</Label>
              <Select value={statusId} onValueChange={setStatusId}>
                <SelectTrigger id="match-status" className="h-9">
                  <SelectValue placeholder={copy.chooseStatus} />
                </SelectTrigger>
                <SelectContent>
                  {matchStatuses.map((status) => (
                    <SelectItem key={status.id} value={status.id}>
                      {statusDisplayName(status, language)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="match-notes">{copy.notes}</Label>
              <Textarea
                id="match-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                className="min-h-9"
                placeholder={copy.optionalNote}
              />
            </div>

            <div className="flex items-end">
              <Button type="button" onClick={() => createMutation.mutate()} disabled={!canCreate}>
                <Plus className="h-4 w-4" />
                {copy.addMatch}
              </Button>
            </div>
          </div>

          {approvingEarly && caseStatus ? (
            <p
              role="status"
              className="border-b border-[var(--color-border)] px-4 py-2 text-sm text-[var(--color-warning)]"
            >
              {copy.earlyApprovalWarning(statusDisplayName(caseStatus, language))}
            </p>
          ) : null}

          {animalsError && (
            <LoadFailure
              error={animalsError}
              onRetry={() => void refetchAnimals()}
              title={adminErrorMessage(animalsError, language) ?? undefined}
              className="rounded-none border-0 border-b"
            />
          )}
          {createMutation.error && (
            <MatchPanelAsyncError
              message={
                codedMatchErrorMessage(createMutation.error, copy) ??
                adminErrorMessage(createMutation.error, language) ??
                ""
              }
            />
          )}
          {savedMessage && !updateMutation.error && (
            <p
              role="status"
              className="border-b border-[var(--color-border)] px-4 py-2 text-sm text-[var(--color-success)]"
            >
              {savedMessage}
            </p>
          )}
          {updateMutation.error && (
            <MatchPanelAsyncError
              message={
                codedMatchErrorMessage(updateMutation.error, copy) ??
                adminErrorMessage(updateMutation.error, language) ??
                ""
              }
            />
          )}
        </>
      )}

      <Table>
        <TableHeader>
          <TableRow className="h-11 bg-[var(--color-surface-2)] hover:bg-[var(--color-surface-2)]">
            <TableHead className="px-4 text-[var(--color-text-muted)]">{copy.animal}</TableHead>
            <TableHead className="text-[var(--color-text-muted)]">{copy.status}</TableHead>
            <TableHead className="text-[var(--color-text-muted)]">{copy.approved}</TableHead>
            <TableHead className="text-[var(--color-text-muted)]">{copy.notes}</TableHead>
            <TableHead className="px-4 text-[var(--color-text-muted)]">{copy.actions}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {matches.length === 0 && (
            <TableRow className="h-16">
              <TableCell colSpan={5} className="px-4 text-[var(--color-text-muted)]">
                {copy.noMatches}
              </TableCell>
            </TableRow>
          )}
          {matches.map((match) => (
            <Fragment key={match.id}>
              <TableRow className="h-16">
                <TableCell className="px-4 font-medium text-[var(--color-panel)]">
                  {formatFallback(match.animalName)}
                </TableCell>
                <TableCell>
                  <StatusBadge status={match.status} />
                </TableCell>
                <TableCell>
                  <Badge
                    variant="outline"
                    className="border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-panel)]"
                  >
                    {match.isApproved ? copy.approved : copy.no}
                  </Badge>
                </TableCell>
                <TableCell className="max-w-md text-[var(--color-text-muted)]">
                  {formatFallback(match.notes)}
                </TableCell>
                <TableCell className="px-4">
                  {!locked && editing?.matchId !== match.id && (
                    <div className="flex flex-wrap gap-2">
                      {approvedStatus && !match.isApproved && (
                        <Button
                          type="button"
                          disabled={updateMutation.isPending}
                          onClick={() => {
                            setSavedMessage("");
                            updateMutation.mutate({
                              matchId: match.id,
                              statusId: approvedStatus.id,
                              notes: match.notes,
                              expectedRevision: match.revision ?? 0,
                            });
                          }}
                          className="min-h-9 px-3"
                        >
                          <Check className="h-4 w-4" />
                          {copy.approveMatch}
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        disabled={updateMutation.isPending}
                        onClick={() => {
                          setSavedMessage("");
                          setEditing({
                            matchId: match.id,
                            statusId: match.status.id,
                            notes: match.notes ?? "",
                            expectedRevision: match.revision ?? 0,
                          });
                        }}
                        className="min-h-9 px-3"
                      >
                        <Pencil className="h-4 w-4" />
                        {copy.edit}
                      </Button>
                    </div>
                  )}
                </TableCell>
              </TableRow>
              {!locked && editing?.matchId === match.id && (
                <TableRow>
                  <TableCell colSpan={5} className="bg-[var(--color-surface-2)] p-4">
                    <form
                      className="grid gap-3 lg:grid-cols-[220px_minmax(240px,1fr)_auto]"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (!editing) return;
                        updateMutation.mutate(editing);
                      }}
                    >
                      <div className="space-y-1.5">
                        <Label htmlFor={`edit-match-status-${match.id}`}>{copy.matchStatus}</Label>
                        <Select
                          value={editing.statusId}
                          onValueChange={(value) =>
                            setEditing((current) =>
                              current ? { ...current, statusId: value } : current,
                            )
                          }
                        >
                          <SelectTrigger id={`edit-match-status-${match.id}`} className="h-10">
                            <SelectValue placeholder={copy.chooseStatus} />
                          </SelectTrigger>
                          <SelectContent>
                            {matchStatuses.map((status) => (
                              <SelectItem key={status.id} value={status.id}>
                                {statusDisplayName(status, language)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`edit-match-notes-${match.id}`}>{copy.notes}</Label>
                        <Textarea
                          id={`edit-match-notes-${match.id}`}
                          value={editing.notes}
                          onChange={(event) =>
                            setEditing((current) =>
                              current ? { ...current, notes: event.target.value } : current,
                            )
                          }
                          className="min-h-10"
                          placeholder={copy.optionalNote}
                        />
                      </div>
                      <div className="flex flex-wrap items-end gap-2">
                        <Button type="submit" disabled={updateMutation.isPending}>
                          {copy.save}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setEditing(null)}
                          disabled={updateMutation.isPending}
                        >
                          {copy.cancel}
                        </Button>
                      </div>
                    </form>
                  </TableCell>
                </TableRow>
              )}
            </Fragment>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}
