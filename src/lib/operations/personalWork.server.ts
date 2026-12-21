import type { SupabaseClient } from "@supabase/supabase-js";

import type { AdminRole } from "../admin/access";
import {
  DEFERRAL_RETURN_REASONS,
  isFollowupDeferrable,
  type DeferralReturnReason,
} from "./followupDeferral";

export type PersonalWorkActor = {
  role: AdminRole;
  authUserId: string;
  email: string;
};

export type PersonalCaseItem = {
  id: string;
  applicantName: string;
  animalType: string;
  createdAt: string;
  href: string;
};

export type PersonalFollowupItem = {
  id: string;
  caseId: string | null;
  title: string;
  dueAt: string | null;
  priority: string | null;
  canDefer?: boolean;
  href: string;
};

export type PersonalDeferredFollowupItem = PersonalFollowupItem & {
  deferredUntil: string;
};

export type PersonalReturnedFollowupItem = {
  id: string;
  caseId: string | null;
  title: string | null;
  dueAt: string | null;
  priority: string | null;
  deferredUntil: string;
  returnedAt: string | null;
  returnReason: DeferralReturnReason;
};

export type PersonalWaitingKind =
  | "adoption_assignment"
  | "adoption_approval"
  | "case_review"
  | "followup_due"
  | "payment_pending"
  | "sponsorship_proof_pending";

export type PersonalWaitingItem = {
  kind: PersonalWaitingKind;
  id: string;
  label: string;
  at: string | null;
  amountCents: number | null;
  provider: string | null;
};

export type PersonalActivityItem = {
  id: string;
  action: string;
  entity: string;
  entityId: string;
  occurredAt: string;
  caseId: string | null;
};

export type PersonalCollection<T> =
  | { state: "ready"; count: number; items: T[] }
  | { state: "unavailable" };

export type CompletedTodayCategory =
  | "adoption"
  | "animalsContent"
  | "finance"
  | "volunteers"
  | "access"
  | "other";

export type CompletedToday =
  | {
      state: "ready";
      total: number;
      categories: Array<{ key: CompletedTodayCategory; count: number }>;
    }
  | { state: "unavailable" };

export type PersonalWorkOverview = {
  role: AdminRole;
  myCases: PersonalCollection<PersonalCaseItem>;
  myFollowups: PersonalCollection<PersonalFollowupItem>;
  deferredFollowups: PersonalCollection<PersonalDeferredFollowupItem>;
  returnedFollowups: PersonalCollection<PersonalReturnedFollowupItem>;
  urgentFollowups: PersonalCollection<PersonalFollowupItem>;
  waitingOnMe: PersonalCollection<PersonalWaitingItem>;
  activityTrail: PersonalCollection<PersonalActivityItem>;
  completedToday: CompletedToday;
};

export type PersonalWorkLoader = (actor: PersonalWorkActor) => Promise<PersonalWorkOverview>;

const CATEGORY_PREFIXES: Array<[CompletedTodayCategory, readonly string[]]> = [
  [
    "adoption",
    [
      "adoption_case.",
      "coordinator_task.",
      "coordinator_status.",
      "coordinator_manual_intake.",
      "animal_match.",
      "successful_adoption.",
      "adopter_profile.",
      "adopter_",
    ],
  ],
  [
    "finance",
    [
      "payment.",
      "payment_",
      "donation.",
      "donation_",
      "receipt.",
      "supporter.",
      "sponsorship.",
      "sponsorship_",
      "crm.",
      "finance.",
      "bank_",
      "refund",
    ],
  ],
  ["volunteers", ["volunteer_", "volunteer.", "internship"]],
  [
    "animalsContent",
    [
      "content.",
      "editorial.",
      "animals.",
      "animal.",
      "faq.",
      "knowledge.",
      "partner-logo.",
      "site.",
      "about",
    ],
  ],
  ["access", ["admin_user.", "admin_access.", "admin_invite."]],
];

function isWorkCompletionAction(action: string) {
  return !action.startsWith("admin_work_deferral.");
}

export function completedActionCategory(action: string): CompletedTodayCategory {
  const normalized = action.toLowerCase();
  return (
    CATEGORY_PREFIXES.find(([, prefixes]) =>
      prefixes.some((prefix) => normalized.startsWith(prefix)),
    )?.[0] ?? "other"
  );
}

export function summarizeCompletedActions(actions: readonly string[]): CompletedToday {
  const counts = new Map<CompletedTodayCategory, number>();
  const workActions = actions.filter(isWorkCompletionAction);
  for (const action of workActions) {
    const key = completedActionCategory(action);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const order: CompletedTodayCategory[] = [
    "adoption",
    "animalsContent",
    "finance",
    "volunteers",
    "access",
    "other",
  ];
  return {
    state: "ready",
    total: workActions.length,
    categories: order
      .filter((key) => (counts.get(key) ?? 0) > 0)
      .map((key) => ({ key, count: counts.get(key)! })),
  };
}

export function summarizeCompletedActionCounts(
  rows: ReadonlyArray<{ action: string; count: number }>,
): CompletedToday {
  const counts = new Map<CompletedTodayCategory, number>();
  let total = 0;
  for (const row of rows) {
    if (!Number.isSafeInteger(row.count) || row.count < 0) continue;
    if (!isWorkCompletionAction(row.action)) continue;
    total += row.count;
    const key = completedActionCategory(row.action);
    counts.set(key, (counts.get(key) ?? 0) + row.count);
  }
  const order: CompletedTodayCategory[] = [
    "adoption",
    "animalsContent",
    "finance",
    "volunteers",
    "access",
    "other",
  ];
  return {
    state: "ready",
    total,
    categories: order
      .filter((key) => (counts.get(key) ?? 0) > 0)
      .map((key) => ({ key, count: counts.get(key)! })),
  };
}

export function unavailablePersonalWork(role: AdminRole): PersonalWorkOverview {
  return {
    role,
    myCases: { state: "unavailable" },
    myFollowups: { state: "unavailable" },
    deferredFollowups: { state: "unavailable" },
    returnedFollowups: { state: "unavailable" },
    urgentFollowups: { state: "unavailable" },
    waitingOnMe: { state: "unavailable" },
    activityTrail: { state: "unavailable" },
    completedToday: { state: "unavailable" },
  };
}

function emptyReady<T>(): PersonalCollection<T> {
  return { state: "ready", count: 0, items: [] };
}

function caseHref(caseId: string) {
  return `/admin/applications/${encodeURIComponent(caseId)}?workflow=case`;
}

function followupHref(caseId: string | null) {
  return caseId ? caseHref(caseId) : "/admin/coordinator/tasks";
}

function isBoundedText(value: unknown, maxLength = 1000): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maxLength;
}

function isNullableText(value: unknown, maxLength = 1000): value is string | null {
  return value === null || isBoundedText(value, maxLength);
}

function isNullableDate(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && Number.isFinite(Date.parse(value)));
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function parseFollowupItem(
  raw: unknown,
  options: { deferred?: boolean; deferrable?: boolean } = {},
): (PersonalFollowupItem & { deferredUntil?: string }) | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (
    !isBoundedText(row.id, 200) ||
    !isNullableText(row.caseId, 200) ||
    !isBoundedText(row.title, 1000) ||
    !isNullableDate(row.dueAt) ||
    !isNullableText(row.priority, 40)
  ) {
    return null;
  }
  if (options.deferrable && typeof row.deferrable !== "boolean") return null;
  if (options.deferred && !isBoundedText(row.deferredUntil, 80)) return null;
  return {
    id: row.id,
    caseId: row.caseId,
    title: row.title,
    dueAt: row.dueAt,
    priority: row.priority,
    ...(options.deferrable ? { canDefer: row.deferrable as boolean } : {}),
    ...(options.deferred ? { deferredUntil: row.deferredUntil as string } : {}),
    href: followupHref(row.caseId),
  };
}

function parseReturnedFollowup(raw: unknown): PersonalReturnedFollowupItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (
    !isBoundedText(row.id, 200) ||
    !isNullableText(row.caseId, 200) ||
    !isNullableText(row.title, 1000) ||
    !isNullableDate(row.dueAt) ||
    !isNullableText(row.priority, 40) ||
    !isBoundedText(row.deferredUntil, 80) ||
    !isNullableDate(row.returnedAt) ||
    typeof row.returnReason !== "string" ||
    !DEFERRAL_RETURN_REASONS.includes(row.returnReason as DeferralReturnReason)
  ) {
    return null;
  }
  return {
    id: row.id,
    caseId: row.caseId,
    title: row.title,
    dueAt: row.dueAt,
    priority: row.priority,
    deferredUntil: row.deferredUntil,
    returnedAt: row.returnedAt,
    returnReason: row.returnReason as DeferralReturnReason,
  };
}

type AssignedDeferredCollections = {
  myFollowups: PersonalCollection<PersonalFollowupItem>;
  deferredFollowups: PersonalCollection<PersonalDeferredFollowupItem>;
  returnedFollowups: PersonalCollection<PersonalReturnedFollowupItem>;
};

function parseAssignedDeferredResult(raw: unknown): AssignedDeferredCollections {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid assigned follow-up response");
  }
  const data = raw as Record<string, unknown>;
  if (
    !isCount(data.activeCount) ||
    !isCount(data.deferredCount) ||
    !isCount(data.returnedCount) ||
    !Array.isArray(data.activeItems) ||
    !Array.isArray(data.deferredItems) ||
    !Array.isArray(data.returnedItems) ||
    data.activeItems.length > 10 ||
    data.deferredItems.length > 500 ||
    data.returnedItems.length > 500 ||
    data.activeCount < data.activeItems.length ||
    data.deferredCount < data.deferredItems.length ||
    data.returnedCount < data.returnedItems.length ||
    (data.activeCount > 0 && data.activeItems.length === 0) ||
    (data.deferredCount > 0 && data.deferredItems.length === 0) ||
    (data.returnedCount > 0 && data.returnedItems.length === 0)
  ) {
    throw new Error("Invalid assigned follow-up response");
  }
  const activeItems = data.activeItems.map((item) => parseFollowupItem(item, { deferrable: true }));
  const deferredItems = data.deferredItems.map((item) =>
    parseFollowupItem(item, { deferred: true }),
  );
  const returnedItems = data.returnedItems.map(parseReturnedFollowup);
  if (
    activeItems.some((item) => item === null) ||
    deferredItems.some((item) => item === null) ||
    returnedItems.some((item) => item === null)
  ) {
    throw new Error("Invalid assigned follow-up response");
  }
  return {
    myFollowups: {
      state: "ready",
      count: data.activeCount,
      items: activeItems as PersonalFollowupItem[],
    },
    deferredFollowups: {
      state: "ready",
      count: data.deferredCount,
      items: deferredItems as PersonalDeferredFollowupItem[],
    },
    returnedFollowups: {
      state: "ready",
      count: data.returnedCount,
      items: returnedItems as PersonalReturnedFollowupItem[],
    },
  };
}

export function createSupabasePersonalWorkLoader(
  client: SupabaseClient,
  now: () => Date = () => new Date(),
): PersonalWorkLoader {
  async function loadMyCases(
    actor: PersonalWorkActor,
  ): Promise<PersonalCollection<PersonalCaseItem>> {
    const { data, count, error } = await client
      .from("adoption_case")
      .select("id,applicant_name,animal_type,created_at", { count: "exact" })
      .eq("assigned_to", actor.authUserId)
      .is("closed_at", null)
      .order("created_at", { ascending: false })
      .limit(3);
    if (error || count == null) throw error ?? new Error("Missing case count");
    const rows = (data ?? []) as Array<{
      id: string;
      applicant_name: string;
      animal_type: string;
      created_at: string;
    }>;
    return {
      state: "ready",
      count,
      items: rows.map((row) => ({
        id: row.id,
        applicantName: row.applicant_name,
        animalType: row.animal_type,
        createdAt: row.created_at,
        href: caseHref(row.id),
      })),
    };
  }

  async function loadAssignedFollowups(
    actor: PersonalWorkActor,
    openStatusIds: string[],
  ): Promise<PersonalCollection<PersonalFollowupItem>> {
    const { data, count, error } = await client
      .from("adoption_followup")
      .select("id,adoption_case_id,title,due_at,priority", { count: "exact" })
      .in("assigned_to", [actor.email, actor.authUserId])
      .in("status_id", openStatusIds)
      .is("completed_at", null)
      .order("due_at", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true })
      .limit(3);
    if (error || count == null) throw error ?? new Error("Missing follow-up count");
    const rows = (data ?? []) as Array<{
      id: string;
      adoption_case_id: string | null;
      title: string;
      due_at: string | null;
      priority: string | null;
    }>;
    return {
      state: "ready",
      count,
      items: rows.map((row) => ({
        id: row.id,
        caseId: row.adoption_case_id,
        title: row.title,
        dueAt: row.due_at,
        priority: row.priority,
        canDefer: isFollowupDeferrable({ priority: row.priority, dueAt: row.due_at }, now()),
        href: row.adoption_case_id ? caseHref(row.adoption_case_id) : "/admin/coordinator/tasks",
      })),
    };
  }

  async function loadUrgentFollowups(
    openStatusIds: string[],
  ): Promise<PersonalCollection<PersonalFollowupItem>> {
    const { data, count, error } = await client
      .from("adoption_followup")
      .select("id,adoption_case_id,title,due_at,priority", { count: "exact" })
      .in("status_id", openStatusIds)
      .in("priority", ["urgent", "high"])
      .is("completed_at", null)
      .order("due_at", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true })
      .limit(3);
    if (error || count == null) throw error ?? new Error("Missing urgent follow-up count");
    const rows = (data ?? []) as Array<{
      id: string;
      adoption_case_id: string | null;
      title: string;
      due_at: string | null;
      priority: string | null;
    }>;
    return {
      state: "ready",
      count,
      items: rows.map((row) => ({
        id: row.id,
        caseId: row.adoption_case_id,
        title: row.title,
        dueAt: row.due_at,
        priority: row.priority,
        canDefer: isFollowupDeferrable({ priority: row.priority, dueAt: row.due_at }, now()),
        href: row.adoption_case_id ? caseHref(row.adoption_case_id) : "/admin/coordinator/tasks",
      })),
    };
  }

  async function loadOpenFollowupStatusIds() {
    const { data, error } = await client
      .from("coordinator_status")
      .select("id")
      .eq("category", "followup")
      .eq("is_active", true)
      .eq("is_final", false)
      .eq("is_closing", false);
    if (error) throw error;
    return ((data ?? []) as Array<{ id: string }>).map((row) => row.id).filter(Boolean);
  }

  async function loadAssignedDeferredFollowups(
    actor: PersonalWorkActor,
  ): Promise<AssignedDeferredCollections> {
    const { data, error } = await client.rpc("admin_personal_assigned_followups", {
      p_actor: actor.authUserId,
      p_limit: 3,
    });
    if (error) throw error;
    return parseAssignedDeferredResult(data);
  }

  async function loadFollowups(actor: PersonalWorkActor) {
    // Urgent work and the deferral read are independent. A deferral failure falls back to the
    // un-deferred assigned query so no work can be hidden by a missing reminder optimization.
    const openStatusIdsPromise = loadOpenFollowupStatusIds().catch(() => null);
    const urgentPromise = openStatusIdsPromise
      .then((openStatusIds) => {
        if (openStatusIds === null) return { state: "unavailable" } as const;
        if (openStatusIds.length === 0) return emptyReady<PersonalFollowupItem>();
        return loadUrgentFollowups(openStatusIds);
      })
      .catch(() => ({ state: "unavailable" }) as const);
    const assignedPromise = loadAssignedDeferredFollowups(actor).catch(
      async (): Promise<AssignedDeferredCollections> => {
        const openStatusIds = await openStatusIdsPromise;
        if (!openStatusIds) {
          return {
            myFollowups: { state: "unavailable" },
            deferredFollowups: { state: "unavailable" },
            returnedFollowups: { state: "unavailable" },
          };
        }
        const myFollowups =
          openStatusIds.length > 0
            ? await loadAssignedFollowups(actor, openStatusIds).catch(
                () => ({ state: "unavailable" }) as const,
              )
            : emptyReady<PersonalFollowupItem>();
        return {
          myFollowups,
          deferredFollowups: { state: "unavailable" },
          returnedFollowups: { state: "unavailable" },
        };
      },
    );
    const [assigned, urgentFollowups] = await Promise.all([assignedPromise, urgentPromise]);
    return { ...assigned, urgentFollowups };
  }

  async function loadWaiting(
    actor: PersonalWorkActor,
  ): Promise<PersonalCollection<PersonalWaitingItem>> {
    const { data, error } = await client.rpc("admin_waiting_on_me", {
      p_actor: actor.authUserId,
      p_limit: 5,
    });
    if (error) throw error;
    if (
      !data ||
      typeof data !== "object" ||
      !("role" in data) ||
      (data as { role?: unknown }).role !== actor.role ||
      !("count" in data) ||
      typeof (data as { count?: unknown }).count !== "number" ||
      !Number.isSafeInteger((data as { count: number }).count) ||
      (data as { count: number }).count < 0 ||
      !("items" in data) ||
      !Array.isArray((data as { items?: unknown }).items)
    ) {
      throw new Error("Invalid waiting work response");
    }
    const rawItems = (data as { items: unknown[] }).items;
    const items: PersonalWaitingItem[] = [];
    for (const raw of rawItems) {
      if (!raw || typeof raw !== "object") continue;
      const row = raw as Record<string, unknown>;
      if (
        typeof row.kind !== "string" ||
        typeof row.id !== "string" ||
        typeof row.label !== "string" ||
        (row.at !== null && typeof row.at !== "string") ||
        (row.amountCents !== null && typeof row.amountCents !== "number") ||
        (row.provider !== null && typeof row.provider !== "string")
      ) {
        continue;
      }
      items.push({
        kind: row.kind as PersonalWaitingKind,
        id: row.id,
        label: row.label,
        at: row.at,
        amountCents: row.amountCents,
        provider: row.provider,
      });
    }
    return { state: "ready", count: (data as { count: number }).count, items };
  }

  async function loadActivity(actor: PersonalWorkActor): Promise<{
    activityTrail: PersonalCollection<PersonalActivityItem>;
    completedToday: CompletedToday;
  }> {
    const { data, error } = await client.rpc("admin_my_activity", {
      p_actor: actor.authUserId,
      p_limit: 8,
    });
    if (error) throw error;
    if (
      !data ||
      typeof data !== "object" ||
      !("items" in data) ||
      !Array.isArray((data as { items?: unknown }).items) ||
      !("completedToday" in data) ||
      !Array.isArray((data as { completedToday?: unknown }).completedToday)
    ) {
      throw new Error("Invalid personal activity response");
    }
    const activityItems: PersonalActivityItem[] = [];
    for (const raw of (data as { items: unknown[] }).items) {
      if (!raw || typeof raw !== "object") continue;
      const row = raw as Record<string, unknown>;
      if (
        typeof row.id !== "string" ||
        typeof row.action !== "string" ||
        typeof row.entity !== "string" ||
        typeof row.entityId !== "string" ||
        typeof row.occurredAt !== "string" ||
        (row.caseId !== null && typeof row.caseId !== "string")
      ) {
        continue;
      }
      activityItems.push({
        id: row.id,
        action: row.action,
        entity: row.entity,
        entityId: row.entityId,
        occurredAt: row.occurredAt,
        caseId: row.caseId,
      });
    }
    const completedRows: Array<{ action: string; count: number }> = [];
    for (const raw of (data as { completedToday: unknown[] }).completedToday) {
      if (!raw || typeof raw !== "object") continue;
      const row = raw as Record<string, unknown>;
      if (typeof row.action !== "string" || typeof row.count !== "number") continue;
      completedRows.push({ action: row.action, count: row.count });
    }
    return {
      activityTrail: { state: "ready", count: activityItems.length, items: activityItems },
      completedToday: summarizeCompletedActionCounts(completedRows),
    };
  }

  return async (actor) => {
    const canAdoption = actor.role === "admin" || actor.role === "staff";
    const [myCases, followups, waitingOnMe, activity] = await Promise.all([
      canAdoption
        ? loadMyCases(actor).catch(() => ({ state: "unavailable" }) as const)
        : Promise.resolve(emptyReady<PersonalCaseItem>()),
      canAdoption
        ? loadFollowups(actor).catch(
            () =>
              ({
                myFollowups: { state: "unavailable" },
                deferredFollowups: { state: "unavailable" },
                returnedFollowups: { state: "unavailable" },
                urgentFollowups: { state: "unavailable" },
              }) as const,
          )
        : Promise.resolve({
            myFollowups: emptyReady<PersonalFollowupItem>(),
            deferredFollowups: emptyReady<PersonalDeferredFollowupItem>(),
            returnedFollowups: emptyReady<PersonalReturnedFollowupItem>(),
            urgentFollowups: emptyReady<PersonalFollowupItem>(),
          }),
      loadWaiting(actor).catch(() => ({ state: "unavailable" }) as const),
      loadActivity(actor).catch(
        () =>
          ({
            activityTrail: { state: "unavailable" },
            completedToday: { state: "unavailable" },
          }) as const,
      ),
    ]);
    return {
      role: actor.role,
      myCases,
      myFollowups: followups.myFollowups,
      deferredFollowups: followups.deferredFollowups,
      returnedFollowups: followups.returnedFollowups,
      urgentFollowups: followups.urgentFollowups,
      waitingOnMe,
      activityTrail: activity.activityTrail,
      completedToday: activity.completedToday,
    };
  };
}
