import type { SupabaseClient } from "@supabase/supabase-js";

import type { AdminRole } from "../admin/access";
import { createSupabasePersonalWorkLoader, type PersonalWorkLoader } from "./personalWork.server";
import { isTaskKey, taskCardText, type TaskKey } from "./taskCardText";
import { measureRequestStage } from "./requestTiming.server";

export type { TaskKey };

export type TaskMetric =
  | { state: "ready"; count: number; oldestAt: string | null }
  | { state: "unavailable" };

export type TaskCard = {
  key: TaskKey;
  label: string;
  guidance: string;
  href: string;
  metric: TaskMetric;
  previews?: TaskPreview[];
};

export type TaskPreview = {
  id: string;
  title: string | null;
  subtitle: string | null;
  at: string | null;
  caseId: string | null;
  amountCents: number | null;
  provider: string | null;
  kind: string | null;
};

type TaskDefinition = Pick<TaskCard, "key" | "label" | "guidance" | "href">;
type TaskCount = { count: number; oldestAt: string | null; previews?: TaskPreview[] };
export type TaskRepository = {
  count(key: TaskKey): Promise<TaskCount>;
  overview?(role: AdminRole): Promise<Map<TaskKey, TaskCount>>;
  personal?: PersonalWorkLoader;
};

const hrefs: Record<TaskKey, string> = {
  adoption_unassigned: "/admin/applications?owner=unassigned&backlog=case",
  followup_overdue: "/admin/coordinator/tasks?due=overdue&backlog=case",
  volunteer_pending: "/admin/volunteers/tasks?pending_scope=all",
  animal_missing_photo: "/admin?section=cat&missingPhoto=true&combined=true&backlog=photo",
  sponsorship_proof_pending: "/admin/sponsorships?proof=pending",
  sponsorship_followup: "/admin/sponsorships?status=needs_followup",
  payment_pending: "/admin?section=payments#manual-confirmations",
  delivery_attention: "/admin?section=payments#delivery-jobs",
  content_drafts: "/admin/content?status=draft",
  content_expired: "/admin/content?quality=expired&backlog=content",
  media_failed: "/admin?section=cat#media-repairs",
};

// The text is zh-HK, as it always was: the admin screen looks up the English text by key.
function definitionFor(key: TaskKey): TaskDefinition {
  return { key, ...taskCardText(key), href: hrefs[key] };
}

const roleKeys: Record<AdminRole, TaskKey[]> = {
  staff: [
    "adoption_unassigned",
    "followup_overdue",
    "volunteer_pending",
    "animal_missing_photo",
    // No sponsorship_proof_pending: reviewing proof is treasurer/admin, and the drawer hides
    // its controls from staff, so the card led nowhere (BUG-28).
  ],
  treasurer: [
    "payment_pending",
    "delivery_attention",
    "sponsorship_proof_pending",
    "sponsorship_followup",
  ],
  admin: [
    "followup_overdue",
    "volunteer_pending",
    "animal_missing_photo",
    "payment_pending",
    "sponsorship_proof_pending",
    "sponsorship_followup",
    "content_drafts",
    "content_expired",
    "media_failed",
    "adoption_unassigned",
    "delivery_attention",
  ],
};

export function selectTaskDefinitions(role: AdminRole): TaskDefinition[] {
  return roleKeys[role].map(definitionFor);
}

function textValue(value: unknown, maxLength = 200): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, maxLength) : null;
}

function numberValue(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

export function sanitizeTaskPreviews(raw: unknown): TaskPreview[] {
  if (!Array.isArray(raw)) return [];
  const previews: TaskPreview[] = [];
  for (const item of raw.slice(0, 3)) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = textValue(row.id, 500);
    if (!id) continue;
    previews.push({
      id,
      title: textValue(row.title),
      subtitle: textValue(row.subtitle, 120),
      at: textValue(row.at, 80),
      caseId: textValue(row.caseId, 80),
      amountCents: numberValue(row.amountCents),
      provider: textValue(row.provider, 40),
      kind: textValue(row.kind, 40),
    });
  }
  return previews;
}

function taskOverviewMap(data: unknown): Map<TaskKey, TaskCount> {
  if (!Array.isArray(data)) throw new Error("Invalid task overview response");
  const metrics = new Map<TaskKey, TaskCount>();
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const value = row as Record<string, unknown>;
    if (typeof value.task_key !== "string" || !isTaskKey(value.task_key)) continue;
    const count =
      typeof value.item_count === "number" ? value.item_count : Number(value.item_count);
    if (!Number.isSafeInteger(count) || count < 0) continue;
    const previews = sanitizeTaskPreviews(value.previews);
    metrics.set(value.task_key, {
      count,
      oldestAt: typeof value.oldest_at === "string" ? value.oldest_at : null,
      ...(previews.length ? { previews } : {}),
    });
  }
  return metrics;
}

export async function readTaskOverview(
  role: AdminRole,
  repository: TaskRepository,
): Promise<TaskCard[]> {
  const selected = selectTaskDefinitions(role);
  let metrics: Array<TaskCount | null>;
  try {
    if (repository.overview) {
      const overview = repository.overview.bind(repository);
      const batch = await measureRequestStage("rpc", () => overview(role));
      metrics = selected.map((card) => batch.get(card.key) ?? null);
    } else {
      const count = repository.count.bind(repository);
      const settled = await measureRequestStage("rpc", () =>
        Promise.allSettled(selected.map((card) => count(card.key))),
      );
      metrics = settled.map((result) => (result.status === "fulfilled" ? result.value : null));
    }
  } catch {
    metrics = selected.map(() => null);
  }
  return selected.map((card, index) => {
    const value = metrics[index];
    const metric: TaskMetric =
      value && Number.isSafeInteger(value.count) && value.count >= 0
        ? {
            state: "ready",
            count: value.count,
            oldestAt: typeof value.oldestAt === "string" ? value.oldestAt : null,
          }
        : { state: "unavailable" };
    return {
      ...card,
      metric,
      ...(value?.previews?.length ? { previews: value.previews } : {}),
    };
  });
}

type Filter = { op: "eq" | "is" | "lt" | "or"; column: string; value: string | null };
type CountSpec = { table: string; oldest: string; filters: Filter[] };
function specFor(key: Exclude<TaskKey, "media_failed">, now: string): CountSpec {
  switch (key) {
    case "adoption_unassigned":
      return {
        table: "adoption_case",
        oldest: "created_at",
        filters: [
          { op: "is", column: "assigned_to", value: null },
          { op: "is", column: "closed_at", value: null },
        ],
      };
    case "followup_overdue":
      return {
        table: "adoption_followup",
        oldest: "due_at",
        filters: [
          { op: "is", column: "completed_at", value: null },
          { op: "lt", column: "due_at", value: now },
        ],
      };
    case "volunteer_pending":
      return {
        table: "volunteer_registration",
        oldest: "created_at",
        filters: [{ op: "eq", column: "status", value: "pending" }],
      };
    case "animal_missing_photo":
      return {
        table: "animals",
        oldest: "created_at",
        filters: [
          { op: "or", column: "", value: "type.eq.cat,type.eq.dog" },
          { op: "or", column: "", value: "image_url.is.null,image_url.eq." },
          { op: "is", column: "retired_at", value: null },
          { op: "is", column: "photo_declined_at", value: null },
        ],
      };
    case "sponsorship_proof_pending":
      return {
        table: "sponsorship_payment_proof",
        oldest: "created_at",
        filters: [{ op: "eq", column: "review_status", value: "pending" }],
      };
    case "sponsorship_followup":
      return {
        table: "sponsorship_pledge",
        oldest: "created_at",
        filters: [{ op: "eq", column: "status", value: "needs_followup" }],
      };
    case "payment_pending":
      return {
        table: "payment",
        oldest: "created_at",
        filters: [
          { op: "eq", column: "status", value: "pending" },
          { op: "or", column: "", value: "provider.eq.fps,provider.eq.payme,provider.eq.manual" },
        ],
      };
    case "delivery_attention":
      return {
        table: "donation_delivery_job",
        oldest: "created_at",
        filters: [
          { op: "or", column: "", value: "status.eq.retryable,status.eq.attention_required" },
        ],
      };
    case "content_drafts":
      return {
        table: "content_item",
        oldest: "created_at",
        filters: [{ op: "eq", column: "status", value: "draft" }],
      };
    case "content_expired":
      return {
        table: "content_item",
        oldest: "effective_until",
        filters: [
          { op: "or", column: "", value: "status.eq.draft,status.eq.published" },
          { op: "lt", column: "effective_until", value: now },
        ],
      };
  }
}

async function countSpec(client: SupabaseClient, spec: CountSpec) {
  let query = client
    .from(spec.table)
    .select(spec.oldest, { count: "exact" })
    .order(spec.oldest, { ascending: true })
    .limit(1);
  for (const filter of spec.filters) {
    if (filter.op === "eq") query = query.eq(filter.column, filter.value);
    if (filter.op === "is") query = query.is(filter.column, null);
    if (filter.op === "lt") query = query.lt(filter.column, filter.value);
    if (filter.op === "or") query = query.or(filter.value ?? "");
  }
  const { data, count, error } = await query;
  if (error || count == null) throw new Error("Task metric unavailable");
  const row: unknown = data?.[0];
  const oldest =
    row && typeof row === "object" && spec.oldest in row
      ? (row as Record<string, unknown>)[spec.oldest]
      : null;
  return { count, oldestAt: typeof oldest === "string" ? oldest : null };
}

export function createSupabaseTaskRepository(
  client: SupabaseClient,
  now = () => new Date(),
): TaskRepository {
  const count = async (key: TaskKey): Promise<TaskCount> => {
    if (key !== "media_failed") return countSpec(client, specFor(key, now().toISOString()));
    const [animal, content] = await Promise.all([
      countSpec(client, {
        table: "animal_publication_media_copy",
        oldest: "created_at",
        filters: [{ op: "eq", column: "repair_status", value: "failed" }],
      }),
      countSpec(client, {
        table: "content_public_asset",
        oldest: "created_at",
        filters: [{ op: "eq", column: "repair_status", value: "failed" }],
      }),
    ]);
    const oldestAt =
      [animal.oldestAt, content.oldestAt].filter((date): date is string => !!date).sort()[0] ??
      null;
    return { count: animal.count + content.count, oldestAt };
  };

  async function legacyOverview(role: AdminRole): Promise<Map<TaskKey, TaskCount>> {
    const { data, error } = await client.rpc("admin_task_overview", { p_role: role });
    if (!error) return taskOverviewMap(data);
    if (error.code !== "PGRST202" && error.code !== "42883") throw error;
    const settled = await Promise.allSettled(
      selectTaskDefinitions(role).map(async (card) => {
        const metric = await count(card.key);
        return [card.key, metric] as const;
      }),
    );
    const metrics = new Map<TaskKey, TaskCount>();
    for (const result of settled) {
      if (result.status === "fulfilled") metrics.set(result.value[0], result.value[1]);
    }
    return metrics;
  }

  return {
    async overview(role) {
      const { data, error } = await client.rpc("admin_task_overview_v2", { p_role: role });
      if (error) {
        // During a staggered rollout the code can reach a database before its migration.
        // Keep the old per-card fallback until the RPC exists; other errors stay unavailable.
        if (error.code === "PGRST202" || error.code === "42883") {
          return legacyOverview(role);
        }
        throw error;
      }
      return taskOverviewMap(data);
    },
    count,
    personal: createSupabasePersonalWorkLoader(client, now),
  };
}
