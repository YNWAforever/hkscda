import { describe, expect, test } from "bun:test";

import { canRoleAccessAdminNavItem, type AdminRole } from "../../../lib/admin/access";
import { ADMIN_NAV_ITEMS } from "../adminNav";
import { compareRoleAccess, roleAccessItemIds, roleAccessPreview } from "./roleAccessModel";

const ROLES: AdminRole[] = ["staff", "treasurer", "admin"];

describe("role access preview", () => {
  test("matches the canonical navigation/access matrix for every role", () => {
    for (const role of ROLES) {
      const derived = roleAccessItemIds(role).sort();
      const canonical = ADMIN_NAV_ITEMS.map((item) => item.id)
        .filter((itemId) => canRoleAccessAdminNavItem(itemId, role))
        .sort();
      expect(derived).toEqual(canonical);
    }
  });

  test("groups pages by navigation group without duplicates", () => {
    const groups = roleAccessPreview("treasurer");
    expect(groups.map((group) => group.groupId)).toEqual(["donations", "system"]);
    expect(groups.find((group) => group.groupId === "donations")?.itemIds).toEqual([
      "sponsorship-pledges",
      "payments",
      "supporters",
    ]);
    const ids = roleAccessItemIds("admin");
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("shows gained and lost pages when role changes", () => {
    const staffToTreasurer = compareRoleAccess("staff", "treasurer");
    expect(staffToTreasurer.gained).toEqual(["supporters"]);
    expect(staffToTreasurer.lost).toContain("applications");
    expect(staffToTreasurer.lost).toContain("content");
    expect(staffToTreasurer.lost).not.toContain("access-management");

    const treasurerToAdmin = compareRoleAccess("treasurer", "admin");
    expect(treasurerToAdmin.gained).toContain("access-management");
    expect(treasurerToAdmin.gained).toContain("coordinator-statuses");
    expect(treasurerToAdmin.lost).toEqual([]);

    expect(compareRoleAccess("admin", "admin").gained).toEqual([]);
    expect(compareRoleAccess("admin", "admin").lost).toEqual([]);
  });
});
