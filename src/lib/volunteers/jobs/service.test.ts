import { expect, test } from "bun:test";
import { authorizedCron } from "./auth.server";
import {
  createVolunteerJobCronHandler,
  createVolunteerRuntimeJobs,
  dueAssessmentPeriod,
  type VolunteerJobRepository,
} from "./service";
test("cron authentication rejects missing and accepts exact bearer", () => {
  expect(authorizedCron(new Request("https://x"), "secret")).toBe(false);
  expect(
    authorizedCron(
      new Request("https://x", { headers: { authorization: "Bearer secret" } }),
      "secret",
    ),
  ).toBe(true);
});
test("one leased run invokes all consumers and never claims delivery", async () => {
  const calls: string[] = [];
  const r: VolunteerJobRepository = {
    claim: async () => true,
    preflight: async () => {
      calls.push("preflight");
    },
    finish: async () => {
      calls.push("finish");
    },
    generate: async () => {
      calls.push("generate");
      return 2;
    },
    persistReleases: async () => {
      calls.push("release");
      return 2;
    },
    promote: async () => {
      calls.push("promote");
      return 1;
    },
    assess: async () => {
      calls.push("assess");
      return true;
    },
    deferNotifications: async () => {
      calls.push("defer");
      return 3;
    },
  };
  expect(await createVolunteerRuntimeJobs(r, () => new Date("2026-09-13T01:20:00Z")).run()).toEqual(
    { kind: "complete", generated: 2, released: 2, promoted: 1, assessment: true, deferred: 3 },
  );
  expect(calls).toEqual([
    "preflight",
    "generate",
    "release",
    "promote",
    "assess",
    "defer",
    "finish",
  ]);
});
test("duplicate hourly lease performs no work", async () => {
  let worked = false;
  const r = {
    claim: async () => false,
    preflight: async () => {
      worked = true;
    },
    finish: async () => {},
    generate: async () => {
      worked = true;
      return 0;
    },
    persistReleases: async () => 0,
    promote: async () => 0,
    assess: async () => false,
    deferNotifications: async () => 0,
  };
  expect((await createVolunteerRuntimeJobs(r).run()).kind).toBe("busy");
  expect(worked).toBe(false);
});

test("failed preflight records the run but performs zero domain work", async () => {
  const calls: string[] = [];
  const work = async () => {
    calls.push("domain");
    return 0;
  };
  const repo = {
    claim: async () => {
      calls.push("claim");
      return true;
    },
    preflight: async () => {
      calls.push("preflight");
      throw Object.assign(new Error("private@example.invalid"), {
        code: "VOLUNTEER_JOB_ACTOR_INVALID",
      });
    },
    finish: async (_bucket: string, _owner: string, status: string) => {
      calls.push(`finish:${status}`);
    },
    generate: work,
    persistReleases: work,
    promote: work,
    assess: async () => {
      await work();
      return false;
    },
    deferNotifications: work,
  };
  const result = await createVolunteerRuntimeJobs(repo).run();
  expect(result).toEqual({
    kind: "failed",
    code: "VOLUNTEER_JOB_ACTOR_INVALID",
    stage: "preflight",
  });
  expect(JSON.stringify(result)).not.toContain("private");
  expect(calls).toEqual(["claim", "preflight", "finish:failed"]);
});

test("the cron returns a persisted failure without the provider message, and hides an unstored one", async () => {
  const recorded = await createVolunteerJobCronHandler(
    () => true,
    async () => ({ kind: "failed", code: "22P02", stage: "generate" }),
  )(new Request("https://example.invalid"));
  expect(recorded.status).toBe(200);
  expect(recorded.headers.get("cache-control")).toBe("no-store");
  expect(await recorded.json()).toEqual({ kind: "failed", code: "22P02", stage: "generate" });

  const unstored = await createVolunteerJobCronHandler(
    () => true,
    async () => {
      throw Object.assign(new Error("smtp private@example.invalid"), { code: "08006" });
    },
  )(new Request("https://example.invalid"));
  expect(unstored.status).toBe(500);
  const body = await unstored.text();
  expect(body).not.toContain("private");
  expect(body).not.toContain("smtp");
  expect(JSON.parse(body)).toEqual({ error: "08006", code: "08006" });

  const denied = await createVolunteerJobCronHandler(
    () => false,
    async () => {
      throw new Error("private@example.invalid");
    },
  )(new Request("https://example.invalid"));
  expect(denied.status).toBe(401);
  expect(await denied.text()).not.toContain("private");
});

test("monthly assessment reconciles after its due time and respects short months", () => {
  const policy = { assessment_day: 1, assessment_time: "09:00", short_month: "last_day" };
  expect(dueAssessmentPeriod(new Date("2026-09-01T00:59:00Z"), policy)).toBeNull();
  expect(dueAssessmentPeriod(new Date("2026-09-01T01:00:00Z"), policy)).toBe("2026-08-01");
  expect(dueAssessmentPeriod(new Date("2026-09-03T04:00:00Z"), policy)).toBe("2026-08-01");
  expect(
    dueAssessmentPeriod(new Date("2026-02-28T04:00:00Z"), {
      ...policy,
      assessment_day: 31,
      short_month: "skip",
    }),
  ).toBeNull();
  expect(
    dueAssessmentPeriod(new Date("2026-02-28T04:00:00Z"), { ...policy, assessment_day: 31 }),
  ).toBe("2026-01-01");
});

test("finish failure never replaces the first domain error or stores private messages", async () => {
  const error = { code: "22P02", message: "private@example.invalid" };
  const results: unknown[] = [];
  const repo = {
    claim: async () => true,
    preflight: async () => {},
    generate: async () => {
      throw error;
    },
    persistReleases: async () => 0,
    promote: async () => 0,
    assess: async () => false,
    deferNotifications: async () => 0,
    finish: async (_b: string, _o: string, _s: string, result: unknown) => {
      results.push(result);
      throw new Error("cleanup private");
    },
  };
  await expect(createVolunteerRuntimeJobs(repo).run()).rejects.toBe(error);
  expect(results[0]).toMatchObject({ error: "22P02", stage: "generate" });
  expect(JSON.stringify(results)).not.toContain("private");
});
test("notification leases start from the time the defer stage begins, not the run start", async () => {
  let tick = Date.parse("2026-09-13T01:00:00Z");
  // Each clock read is eight minutes later, as when generate/promote take a while.
  const clock = () => {
    const at = new Date(tick);
    tick += 8 * 60_000;
    return at;
  };
  const seen: Record<string, string> = {};
  const r: VolunteerJobRepository = {
    claim: async () => true,
    preflight: async () => {},
    finish: async () => {},
    generate: async (now) => {
      seen.generate = now.toISOString();
      return 0;
    },
    persistReleases: async () => 0,
    promote: async () => 0,
    assess: async () => false,
    deferNotifications: async (now) => {
      seen.defer = now.toISOString();
      return 0;
    },
  };
  await createVolunteerRuntimeJobs(r, clock).run();
  expect(seen.generate).toBe("2026-09-13T01:00:00.000Z");
  expect(Date.parse(seen.defer ?? "")).toBeGreaterThan(Date.parse(seen.generate ?? ""));
});
