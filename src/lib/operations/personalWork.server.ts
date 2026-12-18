import type { SupabaseClient } from "@supabase/supabase-js";

import type { AdminRole } from "../admin/access";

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
  href: string;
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
  for (const action of actions) {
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
    total: actions.length,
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

export function createSupabasePersonalWorkLoader(
  client: SupabaseClient,
  _now: () => Date = () => new Date(),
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
        href: row.adoption_case_id ? caseHref(row.adoption_case_id) : "/admin/coordinator/tasks",
      })),
    };
  }

  async function loadFollowups(actor: PersonalWorkActor) {
    const { data, error } = await client
      .from("coordinator_status")
      .select("id")
      .eq("category", "followup")
      .eq("is_active", true)
      .eq("is_final", false)
      .eq("is_closing", false);
    if (error) throw error;
    const openStatusIds = ((data ?? []) as Array<{ id: string }>)
      .map((row) => row.id)
      .filter(Boolean);
    if (openStatusIds.length === 0) {
      return {
        myFollowups: emptyReady<PersonalFollowupItem>(),
        urgentFollowups: emptyReady<PersonalFollowupItem>(),
      };
    }
    const [myFollowups, urgentFollowups] = await Promise.all([
      loadAssignedFollowups(actor, openStatusIds),
      loadUrgentFollowups(openStatusIds),
    ]);
    return { myFollowups, urgentFollowups };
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
                urgentFollowups: { state: "unavailable" },
              }) as const,
          )
        : Promise.resolve({
            myFollowups: emptyReady<PersonalFollowupItem>(),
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
      urgentFollowups: followups.urgentFollowups,
      waitingOnMe,
      activityTrail: activity.activityTrail,
      completedToday: activity.completedToday,
    };
  };
}
