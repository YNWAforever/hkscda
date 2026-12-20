import type { SupabaseClient } from "@supabase/supabase-js";

import type { DonationMethod } from "../donations/contracts";
import type { AdminRole } from "./access";
import {
  ACCESS_HISTORY_ACTIONS,
  ADOPTION_STATUS_HISTORY_ACTIONS,
  isAdminRoleValue,
  isDonationMethod,
  PAYMENT_METHOD_HISTORY_ACTIONS,
  sanitizeHistoryEmail,
  sanitizeHistoryLabel,
  SETUP_HISTORY_SOURCE_LIMIT,
  SETUP_HISTORY_SOURCES,
  SETUP_HISTORY_TOTAL_LIMIT,
  setupHistoryReference,
  type SetupHistoryActionCode,
  type SetupHistoryItem,
  type SetupHistoryResponse,
  type SetupHistorySource,
  type SetupHistoryTarget,
} from "./setupHistory";

export type SetupHistoryAuditRow = {
  id: string;
  actorUserId: string | null;
  action: string;
  entityId: string;
  timestamp: string;
};

export type SetupHistoryPolicyRow = {
  id: string;
  createdAt: string;
  publishedBy: string | null;
};

export type SetupHistoryStatusLabel = {
  labelZh: string | null;
  labelEn: string | null;
};

export type SetupHistoryRepository = {
  readPaymentMethodAudit(limit: number): Promise<SetupHistoryAuditRow[]>;
  readAdoptionStatusAudit(limit: number): Promise<SetupHistoryAuditRow[]>;
  readAccessAudit(limit: number): Promise<SetupHistoryAuditRow[]>;
  readVolunteerPolicyVersions(limit: number): Promise<SetupHistoryPolicyRow[]>;
  readActorEmails(ids: string[]): Promise<Map<string, string>>;
  readPaymentMethods(ids: string[]): Promise<Map<string, DonationMethod>>;
  readCoordinatorStatuses(ids: string[]): Promise<Map<string, SetupHistoryStatusLabel>>;
  readAdminRoles(ids: string[]): Promise<Map<string, AdminRole>>;
};

type Captured<T> = { ok: true; value: T } | { ok: false };

async function capture<T>(promise: Promise<T>): Promise<Captured<T>> {
  try {
    return { ok: true, value: await promise };
  } catch {
    return { ok: false };
  }
}

async function optionalLookup<T>(
  ids: readonly string[],
  read: (ids: string[]) => Promise<Map<string, T>>,
): Promise<Map<string, T>> {
  if (ids.length === 0) return new Map();
  try {
    return await read([...new Set(ids)]);
  } catch {
    return new Map();
  }
}

function stringField(row: Record<string, unknown>, key: string): string | null {
  const value = row[key];
  return typeof value === "string" ? value : null;
}

function auditRows(data: unknown): SetupHistoryAuditRow[] {
  if (!Array.isArray(data)) return [];
  const rows: SetupHistoryAuditRow[] = [];
  for (const item of data) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = stringField(row, "id");
    const action = stringField(row, "action");
    const entityId = stringField(row, "entity_id");
    const timestamp = stringField(row, "timestamp");
    if (!id || !action || !entityId || !timestamp) continue;
    rows.push({
      id,
      actorUserId: stringField(row, "actor_user_id"),
      action,
      entityId,
      timestamp,
    });
  }
  return rows;
}

function policyRows(data: unknown): SetupHistoryPolicyRow[] {
  if (!Array.isArray(data)) return [];
  const rows: SetupHistoryPolicyRow[] = [];
  for (const item of data) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = stringField(row, "id");
    const createdAt = stringField(row, "created_at");
    if (!id || !createdAt) continue;
    rows.push({ id, createdAt, publishedBy: stringField(row, "published_by") });
  }
  return rows;
}

function finiteTimestamp(value: string): number | null {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function validAuditRows(
  result: Captured<SetupHistoryAuditRow[]>,
  actions: Record<string, SetupHistoryActionCode>,
): Array<{
  row: SetupHistoryAuditRow;
  action: SetupHistoryActionCode;
  timestampMs: number;
}> {
  if (!result.ok) return [];
  const mapped: Array<{
    row: SetupHistoryAuditRow;
    action: SetupHistoryActionCode;
    timestampMs: number;
  }> = [];
  for (const row of result.value.slice(0, SETUP_HISTORY_SOURCE_LIMIT)) {
    const action = actions[row.action];
    const timestampMs = finiteTimestamp(row.timestamp);
    if (!action || timestampMs === null) continue;
    mapped.push({ row, action, timestampMs });
  }
  return mapped;
}

function actorEmail(actors: Map<string, string>, actorUserId: string | null): string | null {
  if (!actorUserId) return null;
  return sanitizeHistoryEmail(actors.get(actorUserId));
}

export async function readSetupHistory(
  repository: SetupHistoryRepository,
  now: () => Date = () => new Date(),
): Promise<SetupHistoryResponse> {
  const [paymentResult, statusResult, accessResult, policyResult] = await Promise.all([
    capture(repository.readPaymentMethodAudit(SETUP_HISTORY_SOURCE_LIMIT)),
    capture(repository.readAdoptionStatusAudit(SETUP_HISTORY_SOURCE_LIMIT)),
    capture(repository.readAccessAudit(SETUP_HISTORY_SOURCE_LIMIT)),
    capture(repository.readVolunteerPolicyVersions(SETUP_HISTORY_SOURCE_LIMIT)),
  ]);

  const paymentRows = validAuditRows(paymentResult, PAYMENT_METHOD_HISTORY_ACTIONS);
  const statusRows = validAuditRows(statusResult, ADOPTION_STATUS_HISTORY_ACTIONS);
  const accessRows = validAuditRows(accessResult, ACCESS_HISTORY_ACTIONS);
  const policies = policyResult.ok
    ? policyResult.value.slice(0, SETUP_HISTORY_SOURCE_LIMIT).flatMap((row) => {
        const timestampMs = finiteTimestamp(row.createdAt);
        return timestampMs === null ? [] : [{ row, timestampMs }];
      })
    : [];

  const actorIds = [
    ...paymentRows.map(({ row }) => row.actorUserId),
    ...statusRows.map(({ row }) => row.actorUserId),
    ...accessRows.map(({ row }) => row.actorUserId),
    ...policies.map(({ row }) => row.publishedBy),
  ].filter((value): value is string => Boolean(value));
  const [actors, paymentMethods, statuses, roles] = await Promise.all([
    optionalLookup(actorIds, (ids) => repository.readActorEmails(ids)),
    optionalLookup(
      paymentRows.map(({ row }) => row.entityId),
      (ids) => repository.readPaymentMethods(ids),
    ),
    optionalLookup(
      statusRows.map(({ row }) => row.entityId),
      (ids) => repository.readCoordinatorStatuses(ids),
    ),
    optionalLookup(
      accessRows.map(({ row }) => row.entityId),
      (ids) => repository.readAdminRoles(ids),
    ),
  ]);

  const candidates: Array<{ item: SetupHistoryItem; timestampMs: number }> = [];

  for (const { row, action, timestampMs } of paymentRows) {
    candidates.push({
      timestampMs,
      item: {
        id: `payment:${row.id}`,
        source: "payment_methods",
        action,
        actorEmail: actorEmail(actors, row.actorUserId),
        target: {
          kind: "payment_method",
          method: paymentMethods.get(row.entityId) ?? null,
          reference: setupHistoryReference(row.entityId),
        },
        timestamp: new Date(timestampMs).toISOString(),
      },
    });
  }

  for (const { row, action, timestampMs } of statusRows) {
    const label = statuses.get(row.entityId);
    candidates.push({
      timestampMs,
      item: {
        id: `status:${row.id}`,
        source: "adoption_statuses",
        action,
        actorEmail: actorEmail(actors, row.actorUserId),
        target: {
          kind: "adoption_status",
          labelZh: label?.labelZh ?? null,
          labelEn: label?.labelEn ?? null,
          reference: setupHistoryReference(row.entityId),
        },
        timestamp: new Date(timestampMs).toISOString(),
      },
    });
  }

  for (const { row, action, timestampMs } of accessRows) {
    candidates.push({
      timestampMs,
      item: {
        id: `access:${row.id}`,
        source: "access",
        action,
        actorEmail: actorEmail(actors, row.actorUserId),
        target: {
          kind: "access_account",
          role: roles.get(row.entityId) ?? null,
          reference: setupHistoryReference(row.entityId),
        },
        timestamp: new Date(timestampMs).toISOString(),
      },
    });
  }

  for (const { row, timestampMs } of policies) {
    candidates.push({
      timestampMs,
      item: {
        id: `policy:${row.id}`,
        source: "volunteer_policy",
        action: "volunteer_policy.version_saved",
        actorEmail: actorEmail(actors, row.publishedBy),
        target: { kind: "volunteer_policy", reference: setupHistoryReference(row.id) },
        timestamp: new Date(timestampMs).toISOString(),
      },
    });
  }

  candidates.sort(
    (left, right) =>
      right.timestampMs - left.timestampMs || right.item.id.localeCompare(left.item.id),
  );

  const unavailableSources: SetupHistorySource[] = [];
  if (!paymentResult.ok) unavailableSources.push("payment_methods");
  if (!statusResult.ok) unavailableSources.push("adoption_statuses");
  if (!accessResult.ok) unavailableSources.push("access");
  if (!policyResult.ok) unavailableSources.push("volunteer_policy");

  return {
    items: candidates.slice(0, SETUP_HISTORY_TOTAL_LIMIT).map(({ item }) => item),
    checkedAt: now().toISOString(),
    complete: unavailableSources.length === 0,
    unavailableSources: SETUP_HISTORY_SOURCES.filter((source) =>
      unavailableSources.includes(source),
    ),
  };
}

async function readAudit(
  client: SupabaseClient,
  actions: readonly string[],
  limit: number,
): Promise<SetupHistoryAuditRow[]> {
  const { data, error } = await client
    .from("audit_log")
    .select("id,actor_user_id,action,entity_id,timestamp")
    .in("action", [...actions])
    .order("timestamp", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return auditRows(data);
}

export function createSupabaseSetupHistoryRepository(
  client: SupabaseClient,
): SetupHistoryRepository {
  return {
    readPaymentMethodAudit: (limit) =>
      readAudit(client, Object.keys(PAYMENT_METHOD_HISTORY_ACTIONS), limit),
    readAdoptionStatusAudit: (limit) =>
      readAudit(client, Object.keys(ADOPTION_STATUS_HISTORY_ACTIONS), limit),
    readAccessAudit: (limit) => readAudit(client, Object.keys(ACCESS_HISTORY_ACTIONS), limit),

    async readVolunteerPolicyVersions(limit) {
      const { data, error } = await client
        .from("volunteer_policy_version")
        .select("id,created_at,published_by")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(limit);
      if (error) throw error;
      return policyRows(data);
    },

    async readActorEmails(ids) {
      const { data, error } = await client
        .from("admin_user")
        .select("auth_user_id,email")
        .in("auth_user_id", ids.slice(0, 64))
        .limit(64);
      if (error) throw error;
      const map = new Map<string, string>();
      if (!Array.isArray(data)) return map;
      for (const item of data) {
        if (!item || typeof item !== "object") continue;
        const row = item as Record<string, unknown>;
        const authUserId = stringField(row, "auth_user_id");
        const email = sanitizeHistoryEmail(row.email);
        if (authUserId && email) map.set(authUserId, email);
      }
      return map;
    },

    async readPaymentMethods(ids) {
      const { data, error } = await client
        .from("payment_public_config")
        .select("id,method")
        .in("id", ids.slice(0, 64))
        .limit(64);
      if (error) throw error;
      const map = new Map<string, DonationMethod>();
      if (!Array.isArray(data)) return map;
      for (const item of data) {
        if (!item || typeof item !== "object") continue;
        const row = item as Record<string, unknown>;
        const id = stringField(row, "id");
        if (id && isDonationMethod(row.method)) map.set(id, row.method);
      }
      return map;
    },

    async readCoordinatorStatuses(ids) {
      const { data, error } = await client
        .from("coordinator_status")
        .select("id,label_zh,label_en")
        .in("id", ids.slice(0, 64))
        .limit(64);
      if (error) throw error;
      const map = new Map<string, SetupHistoryStatusLabel>();
      if (!Array.isArray(data)) return map;
      for (const item of data) {
        if (!item || typeof item !== "object") continue;
        const row = item as Record<string, unknown>;
        const id = stringField(row, "id");
        if (!id) continue;
        map.set(id, {
          labelZh: sanitizeHistoryLabel(row.label_zh),
          labelEn: sanitizeHistoryLabel(row.label_en),
        });
      }
      return map;
    },

    async readAdminRoles(ids) {
      const { data, error } = await client
        .from("admin_user")
        .select("id,role")
        .in("id", ids.slice(0, 64))
        .limit(64);
      if (error) throw error;
      const map = new Map<string, AdminRole>();
      if (!Array.isArray(data)) return map;
      for (const item of data) {
        if (!item || typeof item !== "object") continue;
        const row = item as Record<string, unknown>;
        const id = stringField(row, "id");
        if (id && isAdminRoleValue(row.role)) map.set(id, row.role);
      }
      return map;
    },
  };
}
