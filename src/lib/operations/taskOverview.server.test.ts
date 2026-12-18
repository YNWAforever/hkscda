import { expect, test } from "bun:test";
import { readTaskOverview, selectTaskDefinitions } from "./taskOverview.server";

test("each role receives only its permitted task destinations", () => {
  const staff = selectTaskDefinitions("staff");
  const treasurer = selectTaskDefinitions("treasurer");
  const admin = selectTaskDefinitions("admin");
  for (const cards of [staff, treasurer, admin]) {
    expect(cards.length).toBeGreaterThanOrEqual(3);
    expect(new Set(cards.map((card) => card.key)).size).toBe(cards.length);
    expect(cards.every((card) => card.href.startsWith("/admin"))).toBe(true);
  }
  expect(treasurer.map((card) => card.key)).not.toContain("adoption_unassigned");
  expect(staff.map((card) => card.key)).not.toContain("payment_pending");
  expect(admin.find((card) => card.key === "content_expired")).toMatchObject({
    label: "已過期內容",
    href: "/admin/content?quality=expired&backlog=content",
  });
  expect(staff.find((card) => card.key === "animal_missing_photo")?.href).toBe(
    "/admin?section=cat&missingPhoto=true&combined=true&backlog=photo",
  );
  expect(admin).toHaveLength(11);
  expect(admin.find((card) => card.key === "adoption_unassigned")?.href).toBe(
    "/admin/applications?owner=unassigned&backlog=case",
  );
  expect(admin.find((card) => card.key === "followup_overdue")?.href).toBe(
    "/admin/coordinator/tasks?due=overdue&backlog=case",
  );
  expect(treasurer.find((card) => card.key === "payment_pending")?.href).toBe(
    "/admin?section=payments#manual-confirmations",
  );
  // Proof review is a treasurer/admin action; staff no longer get this card (BUG-28).
  expect(treasurer.find((card) => card.key === "sponsorship_proof_pending")?.href).toBe(
    "/admin/sponsorships?proof=pending",
  );
  expect(treasurer.find((card) => card.key === "delivery_attention")?.href).toBe(
    "/admin?section=payments#delivery-jobs",
  );
  expect(treasurer.find((card) => card.key === "sponsorship_followup")?.href).toBe(
    "/admin/sponsorships?status=needs_followup",
  );
});

test("failed source is unavailable, never zero, while other task counts remain", async () => {
  const cards = await readTaskOverview("staff", {
    count: async (key) => {
      if (key === "volunteer_pending") throw new Error("database unavailable");
      return { count: 2, oldestAt: "2026-09-27T01:00:00Z" };
    },
  });
  expect(cards.find((card) => card.key === "volunteer_pending")?.metric).toEqual({
    state: "unavailable",
  });
  // Staff have four cards (BUG-28 removed proof review); one source failed.
  expect(cards.filter((card) => card.metric.state === "ready")).toHaveLength(3);
});

test("role guidance names the action and keeps proof separate from confirmed payment", () => {
  const staff = selectTaskDefinitions("staff");
  const treasurer = selectTaskDefinitions("treasurer");
  const admin = selectTaskDefinitions("admin");
  expect(staff.find((card) => card.key === "volunteer_pending")?.guidance).toContain("核對身份");
  expect(treasurer.find((card) => card.key === "payment_pending")?.guidance).toContain("逐筆");
  expect(treasurer.find((card) => card.key === "sponsorship_proof_pending")?.guidance).toContain(
    "不等於已收款",
  );
  expect(admin.find((card) => card.key === "content_expired")?.guidance).toContain("公開影響");
  expect([...staff, ...treasurer, ...admin].every((card) => card.guidance.length > 0)).toBe(true);
});

test("treasurer sponsorship guidance stays within financial review and hands assignment to staff", () => {
  const card = selectTaskDefinitions("treasurer").find(
    (card) => card.key === "sponsorship_followup",
  )!;
  expect(card.guidance).toContain("核對付款");
  expect(card.guidance).toContain("職員／管理員");
  expect(card.guidance).not.toContain("指派負責人");
});

test("BUG-28: staff do not receive the sponsorship_proof_pending card they cannot act on", async () => {
  const counted: string[] = [];
  const cards = await readTaskOverview("staff", {
    count: async (key) => {
      counted.push(key);
      return { count: 1, oldestAt: "2026-10-01T01:00:00Z" };
    },
  });

  expect(cards.map((card) => card.key)).not.toContain("sponsorship_proof_pending");
  expect(counted).not.toContain("sponsorship_proof_pending");
  expect(selectTaskDefinitions("treasurer").map((card) => card.key)).toContain(
    "sponsorship_proof_pending",
  );
});

test("uses one batch overview call instead of one query per role card", async () => {
  let calls = 0;
  const cards = await readTaskOverview("staff", {
    count: async () => {
      throw new Error("individual count should not run");
    },
    overview: async (role) => {
      calls++;
      expect(role).toBe("staff");
      return new Map([
        ["adoption_unassigned", { count: 5, oldestAt: "2026-10-01T00:00:00.000Z" }],
        ["followup_overdue", { count: 2, oldestAt: "2026-10-02T00:00:00.000Z" }],
        ["volunteer_pending", { count: 3, oldestAt: null }],
        ["animal_missing_photo", { count: 0, oldestAt: null }],
      ]);
    },
  });

  expect(calls).toBe(1);
  expect(cards.map((card) => [card.key, card.metric])).toEqual([
    ["adoption_unassigned", { state: "ready", count: 5, oldestAt: "2026-10-01T00:00:00.000Z" }],
    ["followup_overdue", { state: "ready", count: 2, oldestAt: "2026-10-02T00:00:00.000Z" }],
    ["volunteer_pending", { state: "ready", count: 3, oldestAt: null }],
    ["animal_missing_photo", { state: "ready", count: 0, oldestAt: null }],
  ]);
});

test("a failed batch overview marks cards unavailable instead of showing zero", async () => {
  const cards = await readTaskOverview("treasurer", {
    count: async () => ({ count: 0, oldestAt: null }),
    overview: async () => {
      throw new Error("database unavailable");
    },
  });
  expect(cards).toHaveLength(4);
  expect(cards.every((card) => card.metric.state === "unavailable")).toBe(true);
});
