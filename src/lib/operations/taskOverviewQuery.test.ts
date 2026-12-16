import { describe, expect, test } from "bun:test";

import { taskOverviewQueryOptions } from "./taskOverviewQuery";

const ADMIN = {
  authUserId: "admin-1",
  role: "admin",
  status: "active",
} as const;

describe("taskOverviewQueryOptions", () => {
  test("uses the identity-scoped key and runs only for an active admin", () => {
    const active = taskOverviewQueryOptions(ADMIN);
    expect([...active.queryKey]).toEqual(["admin-task-overview", "admin-1", "admin", "active"]);
    expect(active.enabled).toBe(true);
    expect(active.staleTime).toBe(30_000);
  });

  test("stays disabled without an active verified identity", () => {
    expect(taskOverviewQueryOptions(null).enabled).toBe(false);
    expect(taskOverviewQueryOptions({ ...ADMIN, status: "disabled" }).enabled).toBe(false);
  });
});
