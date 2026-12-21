import { expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  completedActionCategory,
  createSupabasePersonalWorkLoader,
  summarizeCompletedActions,
  summarizeCompletedActionCounts,
  unavailablePersonalWork,
} from "./personalWork.server";

type Row = Record<string, unknown>;

function fakeClient(
  tables: Record<string, Row[]>,
  rpcResults: Record<string, unknown | ((args: Record<string, unknown>) => unknown)> = {},
  rpcErrors: Record<string, { code?: string; message: string }> = {},
) {
  const queriedTables: string[] = [];
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const client = {
    rpc(name: string, args: Record<string, unknown> = {}) {
      rpcCalls.push({ name, args });
      if (rpcErrors[name]) return Promise.resolve({ data: null, error: rpcErrors[name] });
      const value = rpcResults[name];
      const data = typeof value === "function" ? value(args) : (value ?? null);
      return Promise.resolve({ data, error: null });
    },
    from(table: string) {
      queriedTables.push(table);
      const tableRows = tables[table] ?? [];
      const equals: Array<[string, unknown]> = [];
      const nullColumns: string[] = [];
      const inFilters: Array<[string, unknown[]]> = [];
      const lowerBounds: Array<[string, string]> = [];
      const upperBounds: Array<[string, string]> = [];
      const orders: Array<{ column: string; ascending: boolean; nullsFirst?: boolean }> = [];
      let maxRows = 2000;
      const builder = {
        select() {
          return builder;
        },
        eq(column: string, value: unknown) {
          equals.push([column, value]);
          return builder;
        },
        is(column: string, value: unknown) {
          if (value === null) nullColumns.push(column);
          return builder;
        },
        in(column: string, values: unknown[]) {
          inFilters.push([column, values]);
          return builder;
        },
        gte(column: string, value: string) {
          lowerBounds.push([column, value]);
          return builder;
        },
        lt(column: string, value: string) {
          upperBounds.push([column, value]);
          return builder;
        },
        order(column: string, options: { ascending?: boolean; nullsFirst?: boolean } = {}) {
          orders.push({
            column,
            ascending: options.ascending !== false,
            nullsFirst: options.nullsFirst,
          });
          return builder;
        },
        limit(count: number) {
          maxRows = count;
          return builder;
        },
        then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
          let rows = tableRows.filter(
            (row) =>
              equals.every(([column, value]) => row[column] === value) &&
              nullColumns.every((column) => row[column] == null) &&
              inFilters.every(([column, values]) => values.includes(row[column])) &&
              lowerBounds.every(([column, value]) => String(row[column]) >= value) &&
              upperBounds.every(([column, value]) => String(row[column]) < value),
          );
          for (const order of [...orders].reverse()) {
            rows = [...rows].sort((left, right) => {
              const a = left[order.column];
              const b = right[order.column];
              if (a == null && b == null) return 0;
              if (a == null) return order.nullsFirst ? -1 : 1;
              if (b == null) return order.nullsFirst ? 1 : -1;
              const result = String(a).localeCompare(String(b));
              return order.ascending ? result : -result;
            });
          }
          return Promise.resolve({
            data: rows.slice(0, maxRows),
            count: rows.length,
            error: null,
          }).then(resolve, reject);
        },
      };
      return builder;
    },
  };
  return { client: client as unknown as SupabaseClient, queriedTables, rpcCalls };
}

const ACTOR = {
  role: "staff" as const,
  authUserId: "staff-auth-id",
  email: "staff@example.test",
};

function fixtureTables() {
  return {
    adoption_case: [
      {
        id: "case-1",
        assigned_to: ACTOR.authUserId,
        closed_at: null,
        applicant_name: "Assigned applicant",
        animal_type: "cat",
        created_at: "2026-12-17T08:00:00Z",
      },
      {
        id: "case-closed",
        assigned_to: ACTOR.authUserId,
        closed_at: "2026-12-10T08:00:00Z",
        applicant_name: "Closed applicant",
        animal_type: "cat",
        created_at: "2026-12-01T08:00:00Z",
      },
      {
        id: "case-other",
        assigned_to: "someone-else",
        closed_at: null,
        applicant_name: "Other applicant",
        animal_type: "dog",
        created_at: "2026-12-16T08:00:00Z",
      },
    ],
    coordinator_status: [
      {
        id: "open-status",
        category: "followup",
        is_active: true,
        is_final: false,
        is_closing: false,
      },
      {
        id: "done-status",
        category: "followup",
        is_active: true,
        is_final: true,
        is_closing: true,
      },
      {
        id: "case-status",
        category: "adoption_case",
        is_active: true,
        is_final: false,
        is_closing: false,
      },
    ],
    adoption_followup: [
      {
        id: "task-mine-urgent",
        adoption_case_id: "case-1",
        title: "Mine urgent",
        assigned_to: ACTOR.email,
        status_id: "open-status",
        priority: "urgent",
        due_at: "2026-12-18T01:00:00Z",
        completed_at: null,
        created_at: "2026-12-01T00:00:00Z",
      },
      {
        id: "task-mine-auth-id",
        adoption_case_id: "case-2",
        title: "Mine normal",
        assigned_to: ACTOR.authUserId,
        status_id: "open-status",
        priority: "normal",
        due_at: null,
        completed_at: null,
        created_at: "2026-12-02T00:00:00Z",
      },
      {
        id: "task-other-urgent",
        adoption_case_id: "case-3",
        title: "Other urgent",
        assigned_to: "other@example.test",
        status_id: "open-status",
        priority: "urgent",
        due_at: "2026-12-18T00:00:00Z",
        completed_at: null,
        created_at: "2026-12-03T00:00:00Z",
      },
      {
        id: "task-done",
        adoption_case_id: "case-1",
        title: "Done",
        assigned_to: ACTOR.email,
        status_id: "done-status",
        priority: "urgent",
        due_at: "2026-12-01T00:00:00Z",
        completed_at: "2026-12-17T00:00:00Z",
        created_at: "2026-12-01T00:00:00Z",
      },
    ],
  };
}

function fixtureRpc() {
  const staffItems = [
    {
      kind: "followup_due",
      id: "task-mine-urgent",
      label: "Mine urgent",
      at: "2026-12-18T01:00:00Z",
      amountCents: null,
      provider: null,
    },
    {
      kind: "case_review",
      id: "case-1",
      label: "Assigned applicant",
      at: "2026-12-17T08:00:00Z",
      amountCents: null,
      provider: null,
    },
  ];
  const treasurerItems = [
    {
      kind: "payment_pending",
      id: "payment-1",
      label: "manual",
      at: "2026-12-17T09:00:00Z",
      amountCents: 125000,
      provider: "manual",
    },
  ];
  const completedToday = [
    { action: "adoption_case.status_change", count: 1 },
    { action: "coordinator_task.complete", count: 1 },
    { action: "payment.reconcile", count: 1 },
    { action: "editorial.review", count: 1 },
    { action: "volunteer_profile.promote_regular", count: 1 },
    { action: "admin_user.update", count: 1 },
    { action: "custom.event", count: 1 },
  ];
  return {
    admin_personal_assigned_followups: (args: Record<string, unknown>) => {
      if (args.p_actor === "treasurer-auth-id") throw new Error("Treasurer must not call this RPC");
      return {
        activeCount: 2,
        activeItems: [
          {
            id: "task-mine-urgent",
            caseId: "case-1",
            title: "Mine urgent",
            dueAt: "2026-12-18T01:00:00Z",
            priority: "urgent",
            deferrable: false,
          },
          {
            id: "task-mine-auth-id",
            caseId: "case-2",
            title: "Mine normal",
            dueAt: null,
            priority: "normal",
            deferrable: true,
          },
        ],
        deferredCount: 1,
        deferredItems: [
          {
            id: "task-deferred",
            caseId: "case-1",
            title: "Deferred check",
            dueAt: null,
            priority: "low",
            deferredUntil: "2026-12-20T01:00:00Z",
          },
        ],
        returnedCount: 1,
        returnedItems: [
          {
            id: "task-returned",
            caseId: null,
            title: null,
            dueAt: null,
            priority: null,
            deferredUntil: "2026-12-18T01:00:00Z",
            returnedAt: "2026-12-18T00:00:00Z",
            returnReason: "reassigned",
          },
        ],
      };
    },
    admin_waiting_on_me: (args: Record<string, unknown>) =>
      args.p_actor === "treasurer-auth-id"
        ? { role: "treasurer", count: 1, items: treasurerItems }
        : { role: "staff", count: 2, items: staffItems },
    admin_my_activity: {
      items: [
        {
          id: "audit-1",
          action: "adoption_case.assessment_save",
          entity: "adoption_case",
          entityId: "case-1",
          occurredAt: "2026-12-18T03:00:00Z",
          caseId: "case-1",
        },
        {
          id: "audit-2",
          action: "payment.reconcile",
          entity: "payment",
          entityId: "payment-1",
          occurredAt: "2026-12-18T02:00:00Z",
          caseId: null,
        },
      ],
      completedToday,
    },
  };
}

test("classifies audit actions and summarizes completed today", () => {
  expect(completedActionCategory("adoption_case.status_change")).toBe("adoption");
  expect(completedActionCategory("editorial.review")).toBe("animalsContent");
  expect(completedActionCategory("payment.reconcile")).toBe("finance");
  expect(completedActionCategory("volunteer_profile.promote_regular")).toBe("volunteers");
  expect(completedActionCategory("admin_user.update")).toBe("access");
  expect(completedActionCategory("something.else")).toBe("other");
  expect(
    summarizeCompletedActions(["payment.reconcile", "editorial.review", "payment.confirm"]),
  ).toEqual({
    state: "ready",
    total: 3,
    categories: [
      { key: "animalsContent", count: 1 },
      { key: "finance", count: 2 },
    ],
  });
  expect(summarizeCompletedActionCounts([{ action: "payment.reconcile", count: 2500 }])).toEqual({
    state: "ready",
    total: 2500,
    categories: [{ key: "finance", count: 2500 }],
  });
  expect(
    summarizeCompletedActionCounts([
      { action: "admin_work_deferral.set", count: 2 },
      { action: "admin_work_deferral.cleared", count: 1 },
      { action: "payment.reconcile", count: 1 },
    ]),
  ).toEqual({
    state: "ready",
    total: 1,
    categories: [{ key: "finance", count: 1 }],
  });
});

test("loads my cases, my follow-ups, urgent work and today's audit summary", async () => {
  const { client, rpcCalls } = fakeClient(fixtureTables(), fixtureRpc());
  const load = createSupabasePersonalWorkLoader(client, () => new Date("2026-12-18T04:00:00Z"));
  const result = await load(ACTOR);
  expect(result.role).toBe("staff");
  expect(result.myCases).toMatchObject({
    state: "ready",
    count: 1,
  });
  if (result.myCases.state === "ready") {
    expect(result.myCases.items.map((item) => item.id)).toEqual(["case-1"]);
    expect(result.myCases.items[0]?.href).toBe("/admin/applications/case-1?workflow=case");
  }
  expect(result.myFollowups).toMatchObject({ state: "ready", count: 2 });
  if (result.myFollowups.state === "ready") {
    expect(result.myFollowups.items.map((item) => item.id)).toEqual([
      "task-mine-urgent",
      "task-mine-auth-id",
    ]);
  }
  expect(result.deferredFollowups).toMatchObject({ state: "ready", count: 1 });
  if (result.deferredFollowups.state === "ready") {
    expect(result.deferredFollowups.items[0]).toMatchObject({
      id: "task-deferred",
      deferredUntil: "2026-12-20T01:00:00Z",
    });
  }
  expect(result.returnedFollowups).toMatchObject({ state: "ready", count: 1 });
  if (result.returnedFollowups.state === "ready") {
    expect(result.returnedFollowups.items[0]?.returnReason).toBe("reassigned");
  }
  expect(result.urgentFollowups).toMatchObject({ state: "ready", count: 2 });
  if (result.urgentFollowups.state === "ready") {
    expect(result.urgentFollowups.items.map((item) => item.id)).toEqual([
      "task-other-urgent",
      "task-mine-urgent",
    ]);
  }
  expect(result.completedToday).toEqual({
    state: "ready",
    total: 7,
    categories: [
      { key: "adoption", count: 2 },
      { key: "animalsContent", count: 1 },
      { key: "finance", count: 1 },
      { key: "volunteers", count: 1 },
      { key: "access", count: 1 },
      { key: "other", count: 1 },
    ],
  });
  expect(result.waitingOnMe).toMatchObject({ state: "ready", count: 2 });
  if (result.waitingOnMe.state === "ready") {
    expect(result.waitingOnMe.items.map((item) => item.kind)).toEqual([
      "followup_due",
      "case_review",
    ]);
  }
  expect(result.activityTrail).toMatchObject({ state: "ready", count: 2 });
  if (result.activityTrail.state === "ready") {
    expect(result.activityTrail.items[0]?.caseId).toBe("case-1");
  }
  expect(rpcCalls.map((call) => call.name)).toContain("admin_waiting_on_me");
  expect(rpcCalls.map((call) => call.name)).toContain("admin_my_activity");
  expect(rpcCalls.map((call) => call.name)).toContain("admin_personal_assigned_followups");
});

test("a deferral read failure falls back to un-deferred assigned work and keeps urgent work", async () => {
  const { client } = fakeClient(fixtureTables(), fixtureRpc(), {
    admin_personal_assigned_followups: { code: "XX000", message: "read failed" },
  });
  const load = createSupabasePersonalWorkLoader(client, () => new Date("2026-12-18T04:00:00Z"));
  const result = await load(ACTOR);
  expect(result.myFollowups).toMatchObject({ state: "ready", count: 2 });
  expect(result.deferredFollowups).toEqual({ state: "unavailable" });
  expect(result.returnedFollowups).toEqual({ state: "unavailable" });
  expect(result.urgentFollowups).toMatchObject({ state: "ready", count: 2 });
});

test("a malformed deferral payload also fails open without hiding assigned follow-ups", async () => {
  const { client } = fakeClient(fixtureTables(), {
    ...fixtureRpc(),
    admin_personal_assigned_followups: {
      activeCount: 99,
      activeItems: [],
      deferredCount: 0,
      deferredItems: [],
      returnedCount: 0,
      returnedItems: [],
    },
  });
  const load = createSupabasePersonalWorkLoader(client, () => new Date("2026-12-18T04:00:00Z"));
  const result = await load(ACTOR);
  expect(result.myFollowups).toMatchObject({ state: "ready", count: 2 });
  expect(result.deferredFollowups).toEqual({ state: "unavailable" });
  expect(result.urgentFollowups).toMatchObject({ state: "ready", count: 2 });
});

test("treasurers get role-relevant empty personal work without adoption queries", async () => {
  const { client, queriedTables, rpcCalls } = fakeClient(fixtureTables(), fixtureRpc());
  const load = createSupabasePersonalWorkLoader(client, () => new Date("2026-12-18T04:00:00Z"));
  const result = await load({
    ...ACTOR,
    role: "treasurer",
    authUserId: "treasurer-auth-id",
    email: "treasurer@example.test",
  });
  expect(result).toMatchObject({
    role: "treasurer",
    myCases: { state: "ready", count: 0, items: [] },
    myFollowups: { state: "ready", count: 0, items: [] },
    deferredFollowups: { state: "ready", count: 0, items: [] },
    returnedFollowups: { state: "ready", count: 0, items: [] },
    urgentFollowups: { state: "ready", count: 0, items: [] },
  });
  expect(result.completedToday).toMatchObject({ state: "ready", total: 7 });
  expect(result.waitingOnMe).toMatchObject({ state: "ready", count: 1 });
  if (result.waitingOnMe.state === "ready") {
    expect(result.waitingOnMe.items[0]?.kind).toBe("payment_pending");
  }
  expect(queriedTables).not.toContain("adoption_case");
  expect(queriedTables).not.toContain("adoption_followup");
  expect(queriedTables).not.toContain("audit_log");
  expect(rpcCalls.map((call) => call.name)).not.toContain("admin_personal_assigned_followups");
});

test("unavailable personal overview never reports a real zero", () => {
  const result = unavailablePersonalWork("admin");
  expect(result.myCases).toEqual({ state: "unavailable" });
  expect(result.myFollowups).toEqual({ state: "unavailable" });
  expect(result.deferredFollowups).toEqual({ state: "unavailable" });
  expect(result.returnedFollowups).toEqual({ state: "unavailable" });
  expect(result.urgentFollowups).toEqual({ state: "unavailable" });
  expect(result.waitingOnMe).toEqual({ state: "unavailable" });
  expect(result.activityTrail).toEqual({ state: "unavailable" });
  expect(result.completedToday).toEqual({ state: "unavailable" });
});
