import { createAdminAccessHandlers } from "../../../../lib/admin/accessManagement.http.server";
import {
  createSupabaseAdminAccessRepository,
  createSupabaseInviteAuthProvider,
} from "../../../../lib/admin/accessManagement.repository.server";
import { createAdminAccessService } from "../../../../lib/admin/accessManagement.server";
import { invalidateAdminIdentityCache } from "../../../../lib/admin/session.server";
import {
  createSupabaseServiceClient,
  requireAdmin,
} from "../../../../lib/donations/supabase.server";

export function createHandlers() {
  const client = createSupabaseServiceClient();
  const rawService = createAdminAccessService({
    repo: createSupabaseAdminAccessRepository(client),
    auth: createSupabaseInviteAuthProvider(client),
  });
  const service = {
    ...rawService,
    async updateUser(args: Parameters<typeof rawService.updateUser>[0]) {
      const result = await rawService.updateUser(args);
      // Role/status changes take effect locally immediately; other isolates keep the 15s TTL.
      invalidateAdminIdentityCache();
      return result;
    },
  };

  return createAdminAccessHandlers({
    requireAccessAdmin: (request) => requireAdmin(request, ["admin"], client),
    service,
  });
}
