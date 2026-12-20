import type { AdminRole } from "../../../lib/admin/access";
import { ADMIN_NAV_ITEMS, getAdminNavigation } from "../adminNav";
import type { AdminNavGroup, AdminNavItemId } from "../adminNav";

export type RoleAccessGroupPreview = {
  groupId: AdminNavGroup;
  itemIds: AdminNavItemId[];
};

export function roleAccessPreview(role: AdminRole): RoleAccessGroupPreview[] {
  const { groups } = getAdminNavigation(role, "/admin", "cat");
  return groups.map((group) => ({
    groupId: group.id,
    itemIds: group.items.map((item) => item.id),
  }));
}

export function roleAccessItemIds(role: AdminRole): AdminNavItemId[] {
  return roleAccessPreview(role).flatMap((group) => group.itemIds);
}

export function compareRoleAccess(fromRole: AdminRole, toRole: AdminRole) {
  const before = new Set(roleAccessItemIds(fromRole));
  const after = new Set(roleAccessItemIds(toRole));
  return {
    gained: ADMIN_NAV_ITEMS.filter((item) => after.has(item.id) && !before.has(item.id)).map(
      (item) => item.id,
    ),
    lost: ADMIN_NAV_ITEMS.filter((item) => before.has(item.id) && !after.has(item.id)).map(
      (item) => item.id,
    ),
    after: roleAccessPreview(toRole),
  };
}
