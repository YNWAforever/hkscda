import { describe, expect, test } from "bun:test";

import {
  CATCH_UP_GROUP_ORDER,
  CATCH_UP_GROUPS_BY_ROLE,
  healthSnapshotFromChecks,
  sanitizeHealthSnapshot,
  type CatchUpCursor,
  type CatchUpWaitingIds,
} from "./catchUp";
import {
  markCatchUp,
  readCatchUp,
  type CatchUpActor,
  type CatchUpRepository,
} from "./catchUp.server";
import {
  SETUP_HEALTH_CONFIG_CHECK_IDS,
  type SetupHealthConfigCheckId,
  type SetupHealthCheck,
  type SetupHealthResponse,
  type SetupHealthState,
} from "./setupHealth";

const NOW_ISO = "2026-12-20T10:00:00.000Z";
const SINCE_ISO = "2026-12-19T10:00:00.000Z";
const now = () => new Date(NOW_ISO);

const adminActor: CatchUpActor = {
  authUserId: "00000000-0000-4000-8000-0000000000a1",
  role: "admin",
  email: "admin@example.test",
};
const staffActor: CatchUpActor = { ...adminActor, role: "staff", email: "staff@example.test" };
const treasurerActor: CatchUpActor = {
  ...adminActor,
  role: "treasurer",
  email: "treasurer@example.test",
};

const WAITING: CatchUpWaitingIds = {
  caseIds: ["11111111-1111-4111-8111-111111111111"],
  followupIds: ["22222222-2222-4222-8222-222222222222"],
  paymentIds: ["33333333-3333-4333-8333-333333333333"],
  proofIds: ["44444444-4444-4444-8444-444444444444"],
};

function healthResponse(
  overrides: Partial<Record<SetupHealthConfigCheckId, SetupHealthState>> = {},
  generationDays = 0,
): SetupHealthResponse {
  const checks = SETUP_HEALTH_CONFIG_CHECK_IDS.map((id): SetupHealthCheck => {
    const state = overrides[id] ?? (id === "volunteer_generation" ? "info" : "ok");
    return {
      id,
      section:
        id === "payment_methods"
          ? "payments"
          : id === "adoption_statuses"
            ? "adoptions"
            : "volunteers",
      state,
      href: "/admin/setup",
      ...(id === "volunteer_generation" ? { value: generationDays } : {}),
    };
  });
  return { checks, checkedAt: NOW_ISO };
}

function makeRepository(
  options: {
    cursor?: CatchUpCursor | null;
    waiting?: CatchUpWaitingIds;
    counts?: Partial<
      Record<
        "assigned" | "followups" | "payments" | "proofs" | "content" | "volunteer" | "completed",
        number
      >
    >;
  } = {},
) {
  const calls = {
    assigned: 0,
    followups: 0,
    payments: 0,
    proofs: 0,
    content: 0,
    volunteer: 0,
    completed: 0,
    waiting: 0,
  };
  const excludes: Partial<Record<"case" | "followup" | "payment" | "proof", readonly string[]>> =
    {};
  const writes: Array<{
    actor: CatchUpActor;
    at: string;
    snapshot: Record<string, string>;
  }> = [];
  const counts = options.counts ?? {};
  const repository: CatchUpRepository = {
    readCursor: async () => options.cursor ?? null,
    writeCursor: async (actor, at, snapshot) => {
      writes.push({ actor, at, snapshot });
    },
    readWaitingIds: async () => {
      calls.waiting++;
      return options.waiting ?? WAITING;
    },
    countAssignedCases: async (_actor, _since, _now, exclude) => {
      calls.assigned++;
      excludes.case = [...exclude];
      return counts.assigned ?? 2;
    },
    countFollowupsOverdue: async (_since, _now, exclude) => {
      calls.followups++;
      excludes.followup = [...exclude];
      return counts.followups ?? 1;
    },
    countPaymentsWaiting: async (_since, _now, exclude) => {
      calls.payments++;
      excludes.payment = [...exclude];
      return counts.payments ?? 3;
    },
    countProofsWaiting: async (_since, _now, exclude) => {
      calls.proofs++;
      excludes.proof = [...exclude];
      return counts.proofs ?? 4;
    },
    countContentExpired: async () => {
      calls.content++;
      return counts.content ?? 5;
    },
    countVolunteerRegistrations: async () => {
      calls.volunteer++;
      return counts.volunteer ?? 6;
    },
    countCompletedActions: async () => {
      calls.completed++;
      return counts.completed ?? 7;
    },
  };
  return { repository, calls, excludes, writes };
}

function cursorFor(
  role: CatchUpCursor["role"],
  healthSnapshot: Record<string, string> = healthSnapshotFromChecks(healthResponse().checks),
): CatchUpCursor {
  return { role, lastCaughtUpAt: SINCE_ISO, healthSnapshot };
}

describe("since-last-visit catch-up", () => {
  test("returns first visit without digest queries when there is no cursor or the role changed", async () => {
    let healthCalls = 0;
    const fresh = makeRepository();
    const first = await readCatchUp(
      adminActor,
      fresh.repository,
      async () => {
        healthCalls++;
        return healthResponse();
      },
      now,
    );
    expect(first).toEqual({
      role: "admin",
      status: "first_visit",
      lastCaughtUpAt: null,
      checkedAt: NOW_ISO,
      complete: true,
      groups: [],
    });
    expect(Object.values(fresh.calls).every((value) => value === 0)).toBe(true);
    expect(healthCalls).toBe(0);

    const changedRole = makeRepository({
      cursor: cursorFor("staff"),
    });
    const reset = await readCatchUp(
      adminActor,
      changedRole.repository,
      async () => healthResponse(),
      now,
    );
    expect(reset.status).toBe("first_visit");
    expect(reset.lastCaughtUpAt).toBeNull();
    expect(changedRole.calls.assigned).toBe(0);
  });

  test("builds ordered admin groups with waiting exclusions and health-state changes", async () => {
    const { repository, calls, excludes } = makeRepository({
      cursor: cursorFor("admin", {
        ...healthSnapshotFromChecks(healthResponse().checks),
        payment_methods: "attention",
        volunteer_generation: "info:0",
      }),
    });
    const result = await readCatchUp(
      adminActor,
      repository,
      async () => healthResponse({}, 3),
      now,
    );
    expect(result.status).toBe("ready");
    expect(result.complete).toBe(true);
    expect(result.lastCaughtUpAt).toBe(SINCE_ISO);
    expect(result.groups.map((group) => group.id)).toEqual([...CATCH_UP_GROUP_ORDER]);
    expect(result.groups.map((group) => (group.state === "ready" ? group.count : -1))).toEqual([
      2, 1, 3, 4, 5, 6, 7, 2,
    ]);
    expect(calls).toMatchObject({
      assigned: 1,
      followups: 1,
      payments: 1,
      proofs: 1,
      content: 1,
      volunteer: 1,
      completed: 1,
      waiting: 1,
    });
    expect(excludes).toEqual({
      case: WAITING.caseIds,
      followup: WAITING.followupIds,
      payment: WAITING.paymentIds,
      proof: WAITING.proofIds,
    });
  });

  test("keeps staff and treasurer groups inside their permitted queues", async () => {
    const staffRepo = makeRepository({ cursor: cursorFor("staff") });
    const staff = await readCatchUp(
      staffActor,
      staffRepo.repository,
      async () => healthResponse(),
      now,
    );
    expect(staff.groups.map((group) => group.id)).toEqual([...CATCH_UP_GROUPS_BY_ROLE.staff]);
    expect(staffRepo.calls).toMatchObject({
      assigned: 1,
      followups: 1,
      volunteer: 1,
      completed: 1,
      payments: 0,
      proofs: 0,
      content: 0,
    });

    const treasurerRepo = makeRepository({ cursor: cursorFor("treasurer") });
    const treasurer = await readCatchUp(
      treasurerActor,
      treasurerRepo.repository,
      async () => healthResponse(),
      now,
    );
    expect(treasurer.groups.map((group) => group.id)).toEqual([
      ...CATCH_UP_GROUPS_BY_ROLE.treasurer,
    ]);
    expect(treasurerRepo.calls).toMatchObject({
      assigned: 0,
      followups: 0,
      volunteer: 0,
      content: 0,
      payments: 1,
      proofs: 1,
      completed: 1,
    });
  });

  test("keeps available groups when one category or health check fails and refuses incomplete mark", async () => {
    const base = makeRepository({ cursor: cursorFor("admin") });
    const repository: CatchUpRepository = {
      ...base.repository,
      countContentExpired: async () => {
        throw new Error("content count failed");
      },
    };
    const failedHealth = async () => healthResponse({ volunteer_job: "unavailable" });
    const result = await readCatchUp(adminActor, repository, failedHealth, now);
    expect(result.complete).toBe(false);
    expect(result.groups.find((group) => group.id === "content_expired")).toEqual({
      id: "content_expired",
      state: "unavailable",
    });
    expect(result.groups.find((group) => group.id === "setup_health_changes")).toEqual({
      id: "setup_health_changes",
      state: "unavailable",
    });
    expect(result.groups.find((group) => group.id === "assigned_cases")).toEqual({
      id: "assigned_cases",
      state: "ready",
      count: 2,
    });
    const marked = await markCatchUp(adminActor, repository, failedHealth, now);
    expect(marked).toEqual({ kind: "incomplete" });
    expect(base.writes).toEqual([]);
  });

  test("mark catch-up writes one baseline on first visit or role change without digest reads", async () => {
    const firstRepo = makeRepository();
    const first = await markCatchUp(
      adminActor,
      firstRepo.repository,
      async () => healthResponse(),
      now,
    );
    expect(first).toEqual({ kind: "marked", lastCaughtUpAt: NOW_ISO });
    expect(firstRepo.writes).toEqual([
      {
        actor: adminActor,
        at: NOW_ISO,
        snapshot: healthSnapshotFromChecks(healthResponse().checks),
      },
    ]);
    expect(Object.values(firstRepo.calls).every((value) => value === 0)).toBe(true);

    const roleChanged = makeRepository({ cursor: cursorFor("staff") });
    const reset = await markCatchUp(
      adminActor,
      roleChanged.repository,
      async () => healthResponse(),
      now,
    );
    expect(reset.kind).toBe("marked");
    expect(roleChanged.writes).toHaveLength(1);
    expect(roleChanged.writes[0]?.actor.role).toBe("admin");
    expect(roleChanged.calls.assigned).toBe(0);
  });

  test("refuses a first-visit mark when Setup Health cannot be read completely", async () => {
    const repo = makeRepository();
    const incomplete = await markCatchUp(
      adminActor,
      repo.repository,
      async () => healthResponse({ volunteer_job: "unavailable" }),
      now,
    );
    expect(incomplete).toEqual({ kind: "incomplete" });
    expect(repo.writes).toEqual([]);

    const failedRead = await markCatchUp(
      adminActor,
      repo.repository,
      async () => {
        throw new Error("health unavailable");
      },
      now,
    );
    expect(failedRead).toEqual({ kind: "incomplete" });
    expect(repo.writes).toEqual([]);
  });

  test("mark catch-up advances a complete baseline with the current health snapshot", async () => {
    const repo = makeRepository({ cursor: cursorFor("admin") });
    const currentHealth = healthResponse();
    const marked = await markCatchUp(adminActor, repo.repository, async () => currentHealth, now);
    expect(marked).toEqual({ kind: "marked", lastCaughtUpAt: NOW_ISO });
    expect(repo.writes).toEqual([
      {
        actor: adminActor,
        at: NOW_ISO,
        snapshot: healthSnapshotFromChecks(currentHealth.checks),
      },
    ]);
  });

  test("sanitizes cursor health snapshots to bounded state codes", () => {
    expect(
      sanitizeHealthSnapshot({
        payment_methods: "ok",
        volunteer_generation: "info:3",
        arbitrary: "<script>",
        [`x`.repeat(80)]: "ok",
      }),
    ).toEqual({ payment_methods: "ok", volunteer_generation: "info:3" });
    expect(sanitizeHealthSnapshot(["not", "an", "object"])).toEqual({});
  });
});
