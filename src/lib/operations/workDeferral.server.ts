import type { SupabaseClient } from "@supabase/supabase-js";

import {
  workDeferralResultSchema,
  type WorkDeferralCommand,
  type WorkDeferralResult,
} from "./workDeferral";

export type WorkDeferralRepository = {
  set(actorAuthUserId: string, command: WorkDeferralCommand): Promise<WorkDeferralResult>;
};

export function createSupabaseWorkDeferralRepository(
  client: SupabaseClient,
): WorkDeferralRepository {
  return {
    async set(actorAuthUserId, command) {
      const { data, error } = await client.rpc("set_admin_work_deferral", {
        p_actor: actorAuthUserId,
        p_item: command.itemId,
        p_until: command.action === "defer" ? command.until : null,
        p_reason: command.action === "defer" ? command.reason : null,
      });
      if (error) throw error;
      return workDeferralResultSchema.parse(data);
    },
  };
}
