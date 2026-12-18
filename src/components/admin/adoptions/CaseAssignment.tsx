import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { fetchAdminJson } from "../../../lib/admin/http";
import type { AdoptionCaseSummary } from "../../../lib/adoptions/types";
import type { AdoptionAssignmentBulkOperation } from "../../../routes/api/admin/adoptions/assignment-bulk";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "../../ui/dialog";
import { useAdminCopy } from "../i18n/copy";
import { LoadFailure } from "../LoadFailure";
import { assignmentBulkCopy, caseSelectionCopy } from "./copy";

const endpoint = "/api/admin/adoptions/assignment-bulk";
type User = { authUserId: string; email: string; status: string; role: string };

export function CaseAssignment({
  item,
  actor,
  onClose,
}: {
  item: AdoptionCaseSummary;
  actor: string;
  onClose: (saved: boolean, assigneeLabel?: string) => void;
}) {
  const copy = useAdminCopy(caseSelectionCopy);
  const bulk = useAdminCopy(assignmentBulkCopy);
  const cache = useQueryClient();
  const users = useQuery({
    queryKey: ["admin-access-users", actor],
    queryFn: () => fetchAdminJson<{ users: User[] }>("/api/admin/access/users", {}, actor),
  });
  const options =
    users.data?.users.filter(
      (user) => user.status === "active" && ["admin", "staff"].includes(user.role),
    ) ?? [];
  const [assignee, setAssignee] = useState(actor);
  const chosen = options.find((user) => user.authUserId === assignee);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  async function assign() {
    if (!chosen || lock.current || error) return;
    lock.current = true;
    setBusy(true);
    let saved = false;
    try {
      const bytes = new TextEncoder().encode(JSON.stringify([item.id, item.status.id, assignee]));
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const filterHash = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      const preview = await fetchAdminJson<AdoptionAssignmentBulkOperation>(
        endpoint,
        {
          method: "POST",
          body: JSON.stringify({
            action: "preview",
            ids: [item.id],
            assigneeUserId: assignee,
            statusId: item.status.id,
            minAgeDays: 0,
            filterHash,
          }),
        },
        actor,
      );
      const row = preview.items[0];
      if (
        preview.items.length !== 1 ||
        row?.entityId !== item.id ||
        row.beforeAssignee !== null ||
        row.afterAssignee !== assignee ||
        row.status !== "pending" ||
        preview.assigneeUserId !== assignee ||
        preview.statusId !== item.status.id
      ) {
        setError(copy.changed);
        return;
      }
      const result = await fetchAdminJson<AdoptionAssignmentBulkOperation>(
        endpoint,
        {
          method: "POST",
          body: JSON.stringify({ action: "apply", operationId: preview.operationId }),
        },
        actor,
      );
      saved =
        result.items.length === 1 &&
        result.items[0]?.entityId === item.id &&
        result.items[0].status === "succeeded" &&
        result.items[0].afterAssignee === assignee;
      if (!saved) setError(copy.changed);
    } catch {
      setError(bulk.applyFailed);
    } finally {
      await Promise.all(
        ["adoption-cases", "adoption-case", "admin-task-overview"].map((key) =>
          cache.invalidateQueries({ queryKey: [key] }),
        ),
      );
      lock.current = false;
      setBusy(false);
      if (saved) {
        onClose(true, assignee === actor ? copy.selfOwner : (chosen?.email ?? undefined));
      }
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !lock.current) onClose(false);
      }}
    >
      <DialogContent closeLabel={copy.cancel}>
        <DialogHeader>
          <DialogTitle>
            {copy.assign} · {item.applicantName}
          </DialogTitle>
          <DialogDescription>
            {item.requestedAnimalName ? `${item.requestedAnimalName} · ` : null}
            {copy.unassigned}
          </DialogDescription>
        </DialogHeader>
        {users.isError ? (
          <LoadFailure error={users.error} onRetry={() => void users.refetch()} />
        ) : (
          <label className="grid gap-2">
            {copy.owner}
            <select
              className="min-h-11 rounded border px-2"
              value={assignee}
              disabled={busy || !!error}
              onChange={(event) => setAssignee(event.target.value)}
            >
              {options.map((user) => (
                <option key={user.authUserId} value={user.authUserId}>
                  {user.authUserId === actor ? copy.self : user.email}
                </option>
              ))}
            </select>
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => onClose(false)}>
            {copy.cancel}
          </Button>
          <Button
            type="button"
            disabled={!chosen || users.isError || busy || !!error}
            onClick={() => void assign()}
          >
            {busy ? bulk.processing : copy.confirm}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
