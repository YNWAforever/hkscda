import type { SupabaseClient } from "@supabase/supabase-js";

import {
  createSupabaseTaskRepository,
  readTaskOverview,
  type TaskRepository,
} from "../operations/taskOverview.server";
import { measureRequestStage } from "../operations/requestTiming.server";
import { canRoleAccessAdminArea, type AdminRole } from "./access";
import {
  SETUP_HEALTH_TASK_SECTIONS,
  type SetupHealthCheck,
  type SetupHealthResponse,
} from "./setupHealth";
import { readVolunteerJobHealth } from "../volunteers/jobs/health.server";
import type { VolunteerJobHealth } from "../volunteers/jobs/health";

export type SetupHealthRepository = {
  tasks: TaskRepository;
  paymentMethodsConfigured(): Promise<boolean>;
  adoptionStatusesConfigured(): Promise<boolean>;
  volunteerPolicyStatus(): Promise<{
    effectivePolicies: number;
    automaticGenerationDays: number;
  }>;
  volunteerJobState(): Promise<VolunteerJobHealth["state"]>;
};

type Captured<T> = { ok: true; value: T } | { ok: false };

async function capture<T>(promise: Promise<T>): Promise<Captured<T>> {
  try {
    return { ok: true, value: await measureRequestStage("rpc", () => promise) };
  } catch {
    return { ok: false };
  }
}

function generationDaysFromBody(body: unknown): number {
  if (!body || typeof body !== "object") throw new Error("Invalid volunteer policy body");
  const schedule = (body as { schedule?: unknown }).schedule;
  if (!schedule || typeof schedule !== "object")
    throw new Error("Invalid volunteer policy schedule");
  const days = (schedule as { generation_days?: unknown }).generation_days;
  if (typeof days !== "number" || !Number.isSafeInteger(days) || days < 0) {
    throw new Error("Invalid volunteer generation days");
  }
  return days;
}

export function createSupabaseSetupHealthRepository(
  client: SupabaseClient,
  now = () => new Date(),
): SetupHealthRepository {
  return {
    tasks: createSupabaseTaskRepository(client, now),
    async paymentMethodsConfigured() {
      const { data, error } = await client
        .from("payment_public_config")
        .select("id")
        .eq("state", "published")
        .eq("is_publicly_visible", true)
        .limit(1);
      if (error || !Array.isArray(data)) throw error ?? new Error("Payment methods unavailable");
      return data.length > 0;
    },
    async adoptionStatusesConfigured() {
      const { data, error } = await client
        .from("coordinator_status")
        .select("id")
        .eq("is_active", true)
        .limit(1);
      if (error || !Array.isArray(data)) throw error ?? new Error("Adoption statuses unavailable");
      return data.length > 0;
    },
    async volunteerPolicyStatus() {
      const asOf = now().toISOString();
      const { data: schedules, error: scheduleError } = await client
        .from("volunteer_policy_schedule")
        .select("version_id")
        .lte("effective_from", asOf)
        .or(`effective_until.is.null,effective_until.gt.${asOf}`)
        .limit(100);
      if (scheduleError || !Array.isArray(schedules)) {
        throw scheduleError ?? new Error("Volunteer policy schedule unavailable");
      }
      const versionIds = [
        ...new Set(
          schedules
            .map((row) =>
              row && typeof row === "object" && "version_id" in row
                ? (row as { version_id?: unknown }).version_id
                : null,
            )
            .filter((value): value is string => typeof value === "string" && Boolean(value)),
        ),
      ];
      if (versionIds.length === 0) {
        return { effectivePolicies: 0, automaticGenerationDays: 0 };
      }
      const { data: versions, error: versionError } = await client
        .from("volunteer_policy_version")
        .select("id,body")
        .in("id", versionIds)
        .limit(100);
      if (versionError || !Array.isArray(versions) || versions.length === 0) {
        throw versionError ?? new Error("Volunteer policy versions unavailable");
      }
      let automaticGenerationDays = 0;
      for (const row of versions) {
        const body =
          row && typeof row === "object" && "body" in row ? (row as { body?: unknown }).body : null;
        automaticGenerationDays = Math.max(automaticGenerationDays, generationDaysFromBody(body));
      }
      return { effectivePolicies: versions.length, automaticGenerationDays };
    },
    async volunteerJobState() {
      const health = await readVolunteerJobHealth(client, now);
      return health.state;
    },
  };
}

function taskChecks(cards: Awaited<ReturnType<typeof readTaskOverview>>): SetupHealthCheck[] {
  return cards.map((card) => {
    const metric = card.metric;
    return {
      id: card.key,
      section: SETUP_HEALTH_TASK_SECTIONS[card.key],
      href: card.href,
      state: metric.state !== "ready" ? "unavailable" : metric.count > 0 ? "attention" : "ok",
      ...(metric.state === "ready" ? { value: metric.count } : {}),
    };
  });
}

export async function readSetupHealth(
  role: AdminRole,
  repository: SetupHealthRepository,
  now = () => new Date(),
  options: { includeTaskChecks?: boolean } = {},
): Promise<SetupHealthResponse> {
  const includeTaskChecks = options.includeTaskChecks !== false;
  const wantsPaymentMethods = canRoleAccessAdminArea(role, "payments");
  const wantsAdoptionStatuses = canRoleAccessAdminArea(role, "coordinatorStatuses");
  const wantsVolunteerPolicy = canRoleAccessAdminArea(role, "volunteerPolicyManagement");
  const wantsVolunteerJob = canRoleAccessAdminArea(role, "volunteerManagement");

  const [cards, paymentMethods, adoptionStatuses, volunteerPolicy, volunteerJob] =
    await Promise.all([
      includeTaskChecks
        ? readTaskOverview(role, repository.tasks)
        : Promise.resolve([] as Awaited<ReturnType<typeof readTaskOverview>>),
      wantsPaymentMethods ? capture(repository.paymentMethodsConfigured()) : Promise.resolve(null),
      wantsAdoptionStatuses
        ? capture(repository.adoptionStatusesConfigured())
        : Promise.resolve(null),
      wantsVolunteerPolicy ? capture(repository.volunteerPolicyStatus()) : Promise.resolve(null),
      wantsVolunteerJob ? capture(repository.volunteerJobState()) : Promise.resolve(null),
    ]);

  const checks: SetupHealthCheck[] = taskChecks(cards);

  if (wantsPaymentMethods) {
    checks.push({
      id: "payment_methods",
      section: "payments",
      href: "/admin/payment-methods",
      state: !paymentMethods?.ok ? "unavailable" : paymentMethods.value ? "ok" : "attention",
    });
  }
  if (wantsAdoptionStatuses) {
    checks.push({
      id: "adoption_statuses",
      section: "adoptions",
      href: "/admin/coordinator/statuses",
      state: !adoptionStatuses?.ok ? "unavailable" : adoptionStatuses.value ? "ok" : "attention",
    });
  }
  if (wantsVolunteerPolicy) {
    if (volunteerPolicy?.ok) {
      checks.push(
        {
          id: "volunteer_policy",
          section: "volunteers",
          href: "/admin/volunteers/settings",
          state: volunteerPolicy.value.effectivePolicies > 0 ? "ok" : "attention",
        },
        {
          id: "volunteer_generation",
          section: "volunteers",
          href: "/admin/volunteers/settings",
          state: "info",
          value: volunteerPolicy.value.automaticGenerationDays,
        },
      );
    } else {
      checks.push(
        {
          id: "volunteer_policy",
          section: "volunteers",
          href: "/admin/volunteers/settings",
          state: "unavailable",
        },
        {
          id: "volunteer_generation",
          section: "volunteers",
          href: "/admin/volunteers/settings",
          state: "unavailable",
        },
      );
    }
  }
  if (wantsVolunteerJob) {
    checks.push({
      id: "volunteer_job",
      section: "volunteers",
      href: "/admin/volunteers",
      state: !volunteerJob?.ok
        ? "unavailable"
        : volunteerJob.value === "healthy"
          ? "ok"
          : volunteerJob.value === "degraded"
            ? "attention"
            : "unavailable",
    });
  }

  return { checks, checkedAt: now().toISOString() };
}
