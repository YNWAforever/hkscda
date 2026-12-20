import { describe, expect, test } from "bun:test";

import { selectTaskDefinitions, type TaskKey } from "../operations/taskOverview.server";
import type { AdminRole } from "./access";
import type { SetupHealthCheckId } from "./setupHealth";
import { readSetupHealth, type SetupHealthRepository } from "./setupHealth.server";

const NOW = new Date("2026-12-19T12:00:00Z");

function taskOverview(role: AdminRole, counts: Partial<Record<TaskKey, number | "missing">> = {}) {
  const metrics = new Map<TaskKey, { count: number; oldestAt: string | null }>();
  for (const { key } of selectTaskDefinitions(role)) {
    const configured = Object.hasOwn(counts, key) ? counts[key] : 0;
    if (configured === "missing") continue;
    metrics.set(key, { count: configured ?? 0, oldestAt: "2026-12-18T00:00:00Z" });
  }
  return metrics;
}

function repository(
  overrides: {
    role?: AdminRole;
    counts?: Partial<Record<TaskKey, number | "missing">>;
    paymentMethodsConfigured?: () => Promise<boolean>;
    adoptionStatusesConfigured?: () => Promise<boolean>;
    volunteerPolicyStatus?: () => Promise<{
      effectivePolicies: number;
      automaticGenerationDays: number;
    }>;
    volunteerJobState?: () => Promise<"healthy" | "degraded" | "unknown">;
  } = {},
): SetupHealthRepository {
  const role = overrides.role ?? "admin";
  return {
    tasks: {
      overview: async () => taskOverview(role, overrides.counts),
      count: async () => ({ count: 0, oldestAt: null }),
    },
    paymentMethodsConfigured: overrides.paymentMethodsConfigured ?? (async () => true),
    adoptionStatusesConfigured: overrides.adoptionStatusesConfigured ?? (async () => true),
    volunteerPolicyStatus:
      overrides.volunteerPolicyStatus ??
      (async () => ({ effectivePolicies: 1, automaticGenerationDays: 0 })),
    volunteerJobState: overrides.volunteerJobState ?? (async () => "healthy"),
  };
}

describe("setup health checks", () => {
  test("returns every admin check and maps zero to OK, open work to attention and generation to read-only info", async () => {
    const result = await readSetupHealth(
      "admin",
      repository({
        counts: { followup_overdue: 2, content_expired: 0 },
        volunteerPolicyStatus: async () => ({
          effectivePolicies: 1,
          automaticGenerationDays: 0,
        }),
      }),
      () => NOW,
    );

    expect(result.checkedAt).toBe(NOW.toISOString());
    expect(result.checks).toHaveLength(16);
    expect(
      result.checks.filter((check) => check.state === "attention").map((check) => check.id),
    ).toEqual(["followup_overdue"]);
    expect(result.checks.find((check) => check.id === "content_expired")).toMatchObject({
      state: "ok",
      value: 0,
      section: "content",
      href: "/admin/content?quality=expired&backlog=content",
    });
    expect(result.checks.find((check) => check.id === "payment_methods")).toMatchObject({
      state: "ok",
      section: "payments",
      href: "/admin/payment-methods",
    });
    expect(result.checks.find((check) => check.id === "adoption_statuses")).toMatchObject({
      state: "ok",
      href: "/admin/coordinator/statuses",
    });
    expect(result.checks.find((check) => check.id === "volunteer_policy")).toMatchObject({
      state: "ok",
      href: "/admin/volunteers/settings",
    });
    expect(result.checks.find((check) => check.id === "volunteer_generation")).toEqual({
      id: "volunteer_generation",
      section: "volunteers",
      state: "info",
      href: "/admin/volunteers/settings",
      value: 0,
    });
    expect(result.checks.find((check) => check.id === "volunteer_job")).toMatchObject({
      state: "ok",
      href: "/admin/volunteers",
    });
  });

  test("keeps role scopes and never calls readers the role cannot use", async () => {
    let paymentReads = 0;
    let adoptionReads = 0;
    let policyReads = 0;
    let jobReads = 0;
    const scopedRepository = (role: AdminRole) =>
      repository({
        role,
        paymentMethodsConfigured: async () => {
          paymentReads++;
          return true;
        },
        adoptionStatusesConfigured: async () => {
          adoptionReads++;
          return true;
        },
        volunteerPolicyStatus: async () => {
          policyReads++;
          return { effectivePolicies: 1, automaticGenerationDays: 0 };
        },
        volunteerJobState: async () => {
          jobReads++;
          return "healthy";
        },
      });

    const staff = await readSetupHealth("staff", scopedRepository("staff"), () => NOW);
    const expectedStaff: SetupHealthCheckId[] = [
      "adoption_unassigned",
      "animal_missing_photo",
      "followup_overdue",
      "payment_methods",
      "volunteer_job",
      "volunteer_pending",
    ];
    expect(staff.checks.map((check) => check.id).sort()).toEqual(expectedStaff.sort());
    expect(adoptionReads).toBe(0);
    expect(policyReads).toBe(0);
    expect(paymentReads).toBe(1);
    expect(jobReads).toBe(1);

    const treasurer = await readSetupHealth("treasurer", scopedRepository("treasurer"), () => NOW);
    const expectedTreasurer: SetupHealthCheckId[] = [
      "delivery_attention",
      "payment_methods",
      "payment_pending",
      "sponsorship_followup",
      "sponsorship_proof_pending",
    ];
    expect(treasurer.checks.map((check) => check.id).sort()).toEqual(expectedTreasurer.sort());
    expect(adoptionReads).toBe(0);
    expect(policyReads).toBe(0);
    expect(jobReads).toBe(1);
  });

  test("marks each failed or attention state separately without hiding other checks", async () => {
    const result = await readSetupHealth(
      "admin",
      repository({
        counts: { followup_overdue: 2, content_expired: "missing" },
        paymentMethodsConfigured: async () => {
          throw new Error("payment table offline");
        },
        adoptionStatusesConfigured: async () => false,
        volunteerPolicyStatus: async () => ({
          effectivePolicies: 0,
          automaticGenerationDays: 0,
        }),
        volunteerJobState: async () => {
          throw new Error("job table offline");
        },
      }),
      () => NOW,
    );

    expect(result.checks.find((check) => check.id === "payment_methods")?.state).toBe(
      "unavailable",
    );
    expect(result.checks.find((check) => check.id === "adoption_statuses")?.state).toBe(
      "attention",
    );
    expect(result.checks.find((check) => check.id === "volunteer_policy")?.state).toBe("attention");
    expect(result.checks.find((check) => check.id === "volunteer_generation")).toMatchObject({
      state: "info",
      value: 0,
    });
    expect(result.checks.find((check) => check.id === "volunteer_job")?.state).toBe("unavailable");
    expect(result.checks.find((check) => check.id === "content_expired")?.state).toBe(
      "unavailable",
    );
    expect(result.checks.find((check) => check.id === "followup_overdue")?.state).toBe("attention");
  });

  test("reports positive generation days read-only and degraded job health as attention", async () => {
    const result = await readSetupHealth(
      "admin",
      repository({
        volunteerPolicyStatus: async () => ({
          effectivePolicies: 2,
          automaticGenerationDays: 3,
        }),
        volunteerJobState: async () => "degraded",
      }),
      () => NOW,
    );
    expect(result.checks.find((check) => check.id === "volunteer_generation")).toMatchObject({
      state: "info",
      value: 3,
    });
    expect(result.checks.find((check) => check.id === "volunteer_job")?.state).toBe("attention");
  });
});
