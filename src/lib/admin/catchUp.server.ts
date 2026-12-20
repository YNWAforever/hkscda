import type { SupabaseClient } from "@supabase/supabase-js";

import type { AdminIdentity, AdminRole } from "./access";
import {
  CATCH_UP_GROUPS_BY_ROLE,
  countHealthSnapshotChanges,
  emptyCatchUpWaitingIds,
  healthSnapshotFromChecks,
  sanitizeHealthSnapshot,
  type CatchUpCursor,
  type CatchUpGroupId,
  type CatchUpGroupResult,
  type CatchUpResponse,
  type CatchUpWaitingIds,
} from "./catchUp";
import type { SetupHealthResponse } from "./setupHealth";

export type CatchUpActor = Pick<AdminIdentity, "authUserId" | "role" | "email">;

type CountResult = { count: number | null; error: unknown };

export type CatchUpRepository = {
  readCursor(actor: CatchUpActor): Promise<CatchUpCursor | null>;
  writeCursor(
    actor: CatchUpActor,
    lastCaughtUpAt: string,
    healthSnapshot: Record<string, string>,
  ): Promise<void>;
  readWaitingIds(actor: CatchUpActor): Promise<CatchUpWaitingIds>;
  countAssignedCases(
    actor: CatchUpActor,
    since: string,
    now: string,
    excludeIds: readonly string[],
  ): Promise<number>;
  countFollowupsOverdue(since: string, now: string, excludeIds: readonly string[]): Promise<number>;
  countPaymentsWaiting(since: string, now: string, excludeIds: readonly string[]): Promise<number>;
  countProofsWaiting(since: string, now: string, excludeIds: readonly string[]): Promise<number>;
  countContentExpired(since: string, now: string): Promise<number>;
  countVolunteerRegistrations(since: string, now: string): Promise<number>;
  countCompletedActions(actor: CatchUpActor, since: string, now: string): Promise<number>;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROLES = new Set<AdminRole>(["staff", "treasurer", "admin"]);

function safeIds(ids: readonly string[]): string[] {
  return ids.filter((id) => UUID_RE.test(id)).slice(0, 20);
}

function countOrThrow(input: CountResult, label: string): number {
  if (input.error) throw input.error;
  if (input.count === null) throw new Error(`${label} count unavailable`);
  return input.count;
}

export function createSupabaseCatchUpRepository(client: SupabaseClient): CatchUpRepository {
  return {
    async readCursor(actor) {
      const { data, error } = await client
        .from("admin_catchup_state")
        .select("role,last_caught_up_at,health_snapshot")
        .eq("auth_user_id", actor.authUserId)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const role =
        typeof data.role === "string" && ROLES.has(data.role as AdminRole)
          ? (data.role as AdminRole)
          : null;
      if (!role || typeof data.last_caught_up_at !== "string") {
        throw new Error("Invalid catch-up cursor");
      }
      return {
        role,
        lastCaughtUpAt: data.last_caught_up_at,
        healthSnapshot: sanitizeHealthSnapshot(data.health_snapshot),
      };
    },

    async writeCursor(actor, lastCaughtUpAt, healthSnapshot) {
      const { error } = await client.from("admin_catchup_state").upsert(
        {
          auth_user_id: actor.authUserId,
          role: actor.role,
          last_caught_up_at: lastCaughtUpAt,
          health_snapshot: healthSnapshot,
          updated_at: lastCaughtUpAt,
        },
        { onConflict: "auth_user_id" },
      );
      if (error) throw error;
    },

    async readWaitingIds(actor) {
      const { data, error } = await client.rpc("admin_waiting_on_me", {
        p_actor: actor.authUserId,
        p_limit: 20,
      });
      if (error) throw error;
      if (
        !data ||
        typeof data !== "object" ||
        (data as { role?: unknown }).role !== actor.role ||
        !Array.isArray((data as { items?: unknown }).items)
      ) {
        throw new Error("Invalid waiting work response");
      }
      const ids = emptyCatchUpWaitingIds();
      for (const raw of (data as { items: unknown[] }).items.slice(0, 20)) {
        if (!raw || typeof raw !== "object") continue;
        const item = raw as Record<string, unknown>;
        if (typeof item.kind !== "string" || typeof item.id !== "string") continue;
        if (!UUID_RE.test(item.id)) continue;
        if (item.kind === "case_review" || item.kind === "adoption_approval") {
          ids.caseIds.push(item.id);
        } else if (item.kind === "followup_due") {
          ids.followupIds.push(item.id);
        } else if (item.kind === "payment_pending") {
          ids.paymentIds.push(item.id);
        } else if (item.kind === "sponsorship_proof_pending") {
          ids.proofIds.push(item.id);
        }
      }
      return ids;
    },

    async countAssignedCases(actor, since, now, excludeIds) {
      let query = client
        .from("adoption_case")
        .select("id", { count: "exact", head: true })
        .eq("assigned_to", actor.authUserId)
        .is("closed_at", null)
        .gt("updated_at", since)
        .lte("updated_at", now);
      const excluded = safeIds(excludeIds);
      if (excluded.length > 0) query = query.not("id", "in", `(${excluded.join(",")})`);
      return countOrThrow(await query, "assigned cases");
    },

    async countFollowupsOverdue(since, now, excludeIds) {
      let query = client
        .from("adoption_followup")
        .select("id", { count: "exact", head: true })
        .is("completed_at", null)
        .gt("due_at", since)
        .lte("due_at", now);
      const excluded = safeIds(excludeIds);
      if (excluded.length > 0) query = query.not("id", "in", `(${excluded.join(",")})`);
      return countOrThrow(await query, "followups overdue");
    },

    async countPaymentsWaiting(since, now, excludeIds) {
      let query = client
        .from("payment")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending")
        .in("provider", ["fps", "payme", "manual"])
        .gt("created_at", since)
        .lte("created_at", now);
      const excluded = safeIds(excludeIds);
      if (excluded.length > 0) query = query.not("id", "in", `(${excluded.join(",")})`);
      return countOrThrow(await query, "payments waiting");
    },

    async countProofsWaiting(since, now, excludeIds) {
      let query = client
        .from("sponsorship_payment_proof")
        .select("id", { count: "exact", head: true })
        .eq("review_status", "pending")
        .gt("created_at", since)
        .lte("created_at", now);
      const excluded = safeIds(excludeIds);
      if (excluded.length > 0) query = query.not("id", "in", `(${excluded.join(",")})`);
      return countOrThrow(await query, "proofs waiting");
    },

    async countContentExpired(since, now) {
      const result = await client
        .from("content_item")
        .select("id", { count: "exact", head: true })
        .in("status", ["draft", "published"])
        .gt("effective_until", since)
        .lte("effective_until", now);
      return countOrThrow(result, "expired content");
    },

    async countVolunteerRegistrations(since, now) {
      const result = await client
        .from("volunteer_registration")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending")
        .gt("created_at", since)
        .lte("created_at", now);
      return countOrThrow(result, "volunteer registrations");
    },

    async countCompletedActions(actor, since, now) {
      const result = await client
        .from("audit_log")
        .select("id", { count: "exact", head: true })
        .eq("actor_user_id", actor.authUserId)
        .gt("timestamp", since)
        .lte("timestamp", now);
      return countOrThrow(result, "completed actions");
    },
  };
}

type HealthOutcome = { ok: true; value: SetupHealthResponse } | { ok: false };

async function readHealthOutcome(
  readHealth: () => Promise<SetupHealthResponse>,
): Promise<HealthOutcome> {
  try {
    return { ok: true, value: await readHealth() };
  } catch {
    return { ok: false };
  }
}

async function countGroup(
  id: CatchUpGroupId,
  actor: CatchUpActor,
  repository: CatchUpRepository,
  since: string,
  now: string,
  waiting: CatchUpWaitingIds,
): Promise<number> {
  switch (id) {
    case "assigned_cases":
      return repository.countAssignedCases(actor, since, now, waiting.caseIds);
    case "followups_overdue":
      return repository.countFollowupsOverdue(since, now, waiting.followupIds);
    case "payments_waiting":
      return repository.countPaymentsWaiting(since, now, waiting.paymentIds);
    case "proofs_waiting":
      return repository.countProofsWaiting(since, now, waiting.proofIds);
    case "content_expired":
      return repository.countContentExpired(since, now);
    case "volunteer_registrations":
      return repository.countVolunteerRegistrations(since, now);
    case "worked_by_you":
      return repository.countCompletedActions(actor, since, now);
    case "setup_health_changes":
      throw new Error("Setup health is computed from the health snapshot");
  }
}

async function evaluateCatchUp(
  actor: CatchUpActor,
  cursor: CatchUpCursor,
  repository: CatchUpRepository,
  readHealth: () => Promise<SetupHealthResponse>,
  now: string,
): Promise<{
  groups: CatchUpGroupResult[];
  complete: boolean;
  healthSnapshot: Record<string, string>;
}> {
  const waiting = await repository.readWaitingIds(actor).catch(() => emptyCatchUpWaitingIds());
  const groupIds = CATCH_UP_GROUPS_BY_ROLE[actor.role];
  const countedIds = groupIds.filter((id) => id !== "setup_health_changes");
  const [countedResults, health] = await Promise.all([
    Promise.all(
      countedIds.map(async (id): Promise<CatchUpGroupResult> => {
        try {
          return {
            id,
            state: "ready",
            count: await countGroup(id, actor, repository, cursor.lastCaughtUpAt, now, waiting),
          };
        } catch {
          return { id, state: "unavailable" };
        }
      }),
    ),
    readHealthOutcome(readHealth),
  ]);

  let healthSnapshot: Record<string, string> = {};
  let healthGroup: CatchUpGroupResult;
  if (!health.ok) {
    healthGroup = { id: "setup_health_changes", state: "unavailable" };
  } else {
    healthSnapshot = healthSnapshotFromChecks(health.value.checks);
    const changes = countHealthSnapshotChanges(cursor.healthSnapshot, health.value.checks);
    healthGroup = changes.unavailable
      ? { id: "setup_health_changes", state: "unavailable" }
      : { id: "setup_health_changes", state: "ready", count: changes.count };
  }
  const byId = new Map<CatchUpGroupId, CatchUpGroupResult>();
  for (const result of [...countedResults, healthGroup]) byId.set(result.id, result);
  const groups = groupIds.flatMap((id) => {
    const result = byId.get(id);
    return result ? [result] : [];
  });
  return {
    groups,
    complete: groups.every((group) => group.state === "ready"),
    healthSnapshot,
  };
}

export async function readCatchUp(
  actor: CatchUpActor,
  repository: CatchUpRepository,
  readHealth: () => Promise<SetupHealthResponse>,
  now: () => Date = () => new Date(),
): Promise<CatchUpResponse> {
  const checkedAt = now().toISOString();
  const cursor = await repository.readCursor(actor);
  if (!cursor || cursor.role !== actor.role) {
    return {
      role: actor.role,
      status: "first_visit",
      lastCaughtUpAt: null,
      checkedAt,
      complete: true,
      groups: [],
    };
  }
  const evaluated = await evaluateCatchUp(actor, cursor, repository, readHealth, checkedAt);
  return {
    role: actor.role,
    status: "ready",
    lastCaughtUpAt: cursor.lastCaughtUpAt,
    checkedAt,
    complete: evaluated.complete,
    groups: evaluated.groups,
  };
}

export async function markCatchUp(
  actor: CatchUpActor,
  repository: CatchUpRepository,
  readHealth: () => Promise<SetupHealthResponse>,
  now: () => Date = () => new Date(),
): Promise<{ kind: "marked"; lastCaughtUpAt: string } | { kind: "incomplete" }> {
  const markedAt = now().toISOString();
  const cursor = await repository.readCursor(actor);
  if (!cursor || cursor.role !== actor.role) {
    const health = await readHealthOutcome(readHealth);
    if (!health.ok || countHealthSnapshotChanges({}, health.value.checks).unavailable) {
      return { kind: "incomplete" };
    }
    await repository.writeCursor(actor, markedAt, healthSnapshotFromChecks(health.value.checks));
    return { kind: "marked", lastCaughtUpAt: markedAt };
  }
  const evaluated = await evaluateCatchUp(actor, cursor, repository, readHealth, markedAt);
  if (!evaluated.complete) return { kind: "incomplete" };
  await repository.writeCursor(actor, markedAt, evaluated.healthSnapshot);
  return { kind: "marked", lastCaughtUpAt: markedAt };
}
