import { describe, expect, test } from "bun:test";

import type { DonationMethod } from "../donations/contracts";
import type { AdminRole } from "./access";
import {
  filteredSetupHistoryItems,
  sanitizeHistoryEmail,
  sanitizeHistoryLabel,
  setupHistoryReference,
  type SetupHistoryActionCode,
} from "./setupHistory";
import {
  readSetupHistory,
  type SetupHistoryAuditRow,
  type SetupHistoryPolicyRow,
  type SetupHistoryRepository,
  type SetupHistoryStatusLabel,
} from "./setupHistory.server";

const NOW = new Date("2026-12-20T12:00:00.000Z");

type Overrides = {
  paymentAudit?: () => Promise<SetupHistoryAuditRow[]>;
  statusAudit?: () => Promise<SetupHistoryAuditRow[]>;
  accessAudit?: () => Promise<SetupHistoryAuditRow[]>;
  policies?: () => Promise<SetupHistoryPolicyRow[]>;
  actors?: () => Promise<Map<string, string>>;
  methods?: () => Promise<Map<string, DonationMethod>>;
  statuses?: () => Promise<Map<string, SetupHistoryStatusLabel>>;
  roles?: () => Promise<Map<string, AdminRole>>;
};

function makeRepository(overrides: Overrides = {}) {
  const limits: number[] = [];
  const lookups: string[] = [];
  const repository: SetupHistoryRepository = {
    readPaymentMethodAudit: async (limit) => {
      limits.push(limit);
      return overrides.paymentAudit ? overrides.paymentAudit() : [];
    },
    readAdoptionStatusAudit: async (limit) => {
      limits.push(limit);
      return overrides.statusAudit ? overrides.statusAudit() : [];
    },
    readAccessAudit: async (limit) => {
      limits.push(limit);
      return overrides.accessAudit ? overrides.accessAudit() : [];
    },
    readVolunteerPolicyVersions: async (limit) => {
      limits.push(limit);
      return overrides.policies ? overrides.policies() : [];
    },
    readActorEmails: async (ids) => {
      lookups.push(`actors:${ids.length}`);
      return overrides.actors ? overrides.actors() : new Map();
    },
    readPaymentMethods: async (ids) => {
      lookups.push(`methods:${ids.length}`);
      return overrides.methods ? overrides.methods() : new Map();
    },
    readCoordinatorStatuses: async (ids) => {
      lookups.push(`statuses:${ids.length}`);
      return overrides.statuses ? overrides.statuses() : new Map();
    },
    readAdminRoles: async (ids) => {
      lookups.push(`roles:${ids.length}`);
      return overrides.roles ? overrides.roles() : new Map();
    },
  };
  return { repository, limits, lookups };
}

function audit(
  id: string,
  action: string,
  entityId: string,
  timestamp: string,
  actorUserId = "actor-1",
): SetupHistoryAuditRow {
  return { id, action, entityId, timestamp, actorUserId };
}

function expectedAction(value: string): SetupHistoryActionCode {
  return value as SetupHistoryActionCode;
}

describe("setup history reads", () => {
  test("merges all four bounded sources in newest-first order with safe labels", async () => {
    const repo = makeRepository({
      paymentAudit: async () => [
        audit(
          "p1",
          "payment_public_config.update",
          "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          "2026-12-20T05:00:00.000Z",
        ),
      ],
      statusAudit: async () => [
        audit(
          "s1",
          "coordinator_status.update",
          "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          "2026-12-20T04:00:00.000Z",
          "actor-2",
        ),
      ],
      accessAudit: async () => [
        audit(
          "a1",
          "admin_user.role_update",
          "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          "2026-12-20T03:00:00.000Z",
        ),
      ],
      policies: async () => [
        {
          id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
          createdAt: "2026-12-20T02:00:00.000Z",
          publishedBy: "actor-2",
        },
      ],
      actors: async () =>
        new Map([
          ["actor-1", "admin@example.test"],
          ["actor-2", "ops@example.test"],
        ]),
      methods: async () => new Map([["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "fps"]]),
      statuses: async () =>
        new Map([
          ["bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", { labelZh: "待聯絡", labelEn: "To contact" }],
        ]),
      roles: async () => new Map([["cccccccc-cccc-4ccc-8ccc-cccccccccccc", "staff"]]),
    });

    const result = await readSetupHistory(repo.repository, () => NOW);
    expect(result.checkedAt).toBe(NOW.toISOString());
    expect(result.complete).toBe(true);
    expect(result.unavailableSources).toEqual([]);
    expect(repo.limits).toEqual([8, 8, 8, 8]);
    expect(repo.lookups).toEqual(["actors:2", "methods:1", "statuses:1", "roles:1"]);
    expect(result.items.map((item) => item.id)).toEqual([
      "payment:p1",
      "status:s1",
      "access:a1",
      "policy:dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    ]);
    expect(result.items[0]).toMatchObject({
      source: "payment_methods",
      action: "payment_method.updated",
      actorEmail: "admin@example.test",
      target: { kind: "payment_method", method: "fps", reference: "AAAAAA" },
    });
    expect(result.items[1]).toMatchObject({
      source: "adoption_statuses",
      action: "adoption_status.updated",
      actorEmail: "ops@example.test",
      target: {
        kind: "adoption_status",
        labelZh: "待聯絡",
        labelEn: "To contact",
        reference: "BBBBBB",
      },
    });
    expect(result.items[2]).toMatchObject({
      source: "access",
      action: "access.role_changed",
      target: { kind: "access_account", role: "staff", reference: "CCCCCC" },
    });
    expect(result.items[3]).toMatchObject({
      source: "volunteer_policy",
      action: "volunteer_policy.version_saved",
      target: { kind: "volunteer_policy", reference: "DDDDDD" },
    });
    expect(result.items[0]?.action).toBe(expectedAction("payment_method.updated"));
    // The response carries no raw audit details or account identifiers.
    expect(JSON.stringify(result)).not.toContain("actor-1");
    expect(JSON.stringify(result)).not.toContain("targetEmail");
    expect(JSON.stringify(result)).not.toContain("aaaaaaaa-aaaa");
  });

  test("keeps other sources when one read fails and reports only safe unavailable names", async () => {
    const repo = makeRepository({
      paymentAudit: async () => {
        throw new Error("audit offline");
      },
      statusAudit: async () => [
        audit("s1", "coordinator_status.create", "status-1", "2026-12-20T04:00:00.000Z"),
      ],
      accessAudit: async () => [],
      policies: async () => [
        { id: "policy-1", createdAt: "2026-12-20T02:00:00.000Z", publishedBy: null },
      ],
      actors: async () => {
        throw new Error("lookup offline");
      },
      statuses: async () => {
        throw new Error("lookup offline");
      },
    });
    const result = await readSetupHistory(repo.repository, () => NOW);
    expect(result.complete).toBe(false);
    expect(result.unavailableSources).toEqual(["payment_methods"]);
    expect(result.items.map((item) => item.source)).toEqual([
      "adoption_statuses",
      "volunteer_policy",
    ]);
    expect(result.items[0]?.actorEmail).toBeNull();
    expect(result.items[0]?.target).toMatchObject({
      kind: "adoption_status",
      labelZh: null,
      labelEn: null,
    });
  });

  test("bounds each source and the merged response to eight entries", async () => {
    const manyAudit = (prefix: string, action: string): SetupHistoryAuditRow[] =>
      Array.from({ length: 12 }, (_, index) =>
        audit(
          `${prefix}${index}`,
          action,
          `${prefix}-entity-${index}`,
          new Date(Date.UTC(2026, 11, 20, 5, 59 - index)).toISOString(),
        ),
      );
    const repo = makeRepository({
      paymentAudit: async () => manyAudit("p", "payment_public_config.update"),
      statusAudit: async () => manyAudit("s", "coordinator_status.update"),
      accessAudit: async () => manyAudit("a", "admin_user.role_update"),
      policies: async () =>
        manyAudit("v", "volunteer_policy.version_saved").map((row) => ({
          id: row.id,
          createdAt: row.timestamp,
          publishedBy: null,
        })),
    });
    const result = await readSetupHistory(repo.repository, () => NOW);
    expect(result.items).toHaveLength(8);
    expect(new Set(result.items.map((item) => item.id)).size).toBe(8);
    // Unknown audit actions returned by a broken repository are dropped rather than exposed.
    const unknown = makeRepository({
      paymentAudit: async () => [
        audit("bad", "payment_public_config.unexpected", "config-1", NOW.toISOString()),
      ],
    });
    expect((await readSetupHistory(unknown.repository, () => NOW)).items).toEqual([]);
  });
});

describe("setup history sanitizers", () => {
  test("filters the compact history by source and keeps newest-first order", () => {
    const items = [
      {
        id: "a",
        source: "payment_methods" as const,
        action: "payment_method.updated" as const,
        actorEmail: null,
        target: { kind: "payment_method" as const, method: "fps" as const, reference: "AAAAAA" },
        timestamp: "2026-12-20T03:00:00.000Z",
      },
      {
        id: "b",
        source: "access" as const,
        action: "access.updated" as const,
        actorEmail: null,
        target: { kind: "access_account" as const, role: "staff" as const, reference: "BBBBBB" },
        timestamp: "2026-12-20T02:00:00.000Z",
      },
      {
        id: "c",
        source: "payment_methods" as const,
        action: "payment_method.created" as const,
        actorEmail: null,
        target: { kind: "payment_method" as const, method: "fps" as const, reference: "CCCCCC" },
        timestamp: "2026-12-20T01:00:00.000Z",
      },
    ];
    expect(filteredSetupHistoryItems(items, "all").map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(filteredSetupHistoryItems(items, "payment_methods").map((item) => item.id)).toEqual([
      "a",
      "c",
    ]);
    expect(filteredSetupHistoryItems(items, "access").map((item) => item.id)).toEqual(["b"]);
  });

  test("only accepts bounded email-like actor labels and strips control characters from labels", () => {
    expect(sanitizeHistoryEmail("  Admin@Example.Test  ")).toBe("Admin@Example.Test");
    expect(sanitizeHistoryEmail("not-an-email")).toBeNull();
    expect(sanitizeHistoryEmail("a@b.test\nforged")).toBeNull();
    expect(sanitizeHistoryEmail(`${"a".repeat(250)}@b.test`)).toBeNull();
    expect(sanitizeHistoryLabel("  Pending\n\tcontact  ")).toBe("Pending contact");
    expect(sanitizeHistoryLabel("x".repeat(120))).toHaveLength(80);
    expect(sanitizeHistoryLabel("   ")).toBeNull();
  });

  test("creates only a short non-identifying reference from an entity id", () => {
    expect(setupHistoryReference("dddddddd-dddd-4ddd-8ddd-dddddddddddd")).toBe("DDDDDD");
    expect(setupHistoryReference("abc")).toBe("");
    expect(setupHistoryReference(null)).toBe("");
  });
});
