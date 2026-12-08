import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { countAdoptionMonths } from "../adoptions/adoptionMonthlyCounts.server";
import type { TrailingMonth } from "../adoptions/publicImpact";
import {
  AdoptionImpactConflictError,
  type AdoptionImpactRepository,
  type AdoptionImpactRow,
} from "./service";
import type { AdoptionImpactValue } from "./types";

const rowSchema = z.object({
  month: z.string().min(10),
  count: z.number().int().min(0),
  version: z.number().int().positive(),
  updated_at: z.string(),
});

const valueSchema = z.object({
  month: z.string().min(10),
  // The delete RPC returns no count; the value is zero once the row is gone.
  count: z.number().int().min(0).optional(),
  version: z.number().int().positive(),
});

function monthKey(value: string) {
  return value.slice(0, 7);
}

function throwRepositoryError(error: unknown): never {
  const code =
    error && typeof error === "object" && "code" in error
      ? String((error as { code?: unknown }).code)
      : null;
  // 40001 is the RPC's version fence. 23505 is two first saves racing for a
  // month that did not exist yet: the loser must reload rather than retry blindly.
  if (code === "40001" || code === "23505") {
    throw new AdoptionImpactConflictError("Adoption figure changed; reload the latest month");
  }
  throw error;
}

function value(data: unknown): AdoptionImpactValue {
  const parsed = valueSchema.parse(data);
  return {
    month: monthKey(parsed.month),
    count: parsed.count ?? 0,
    version: parsed.version,
  };
}

/** Reads the association-provided rows for the supplied `YYYY-MM` months. */
export async function listAdoptionImpactMonths(
  client: SupabaseClient,
  monthKeys: string[],
): Promise<AdoptionImpactRow[]> {
  if (monthKeys.length === 0) return [];
  const { data, error } = await client
    .from("adoption_impact_months")
    .select("month,count,version,updated_at")
    .in(
      "month",
      monthKeys.map((month) => `${month}-01`),
    )
    .order("month", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((entry) => {
    const parsed = rowSchema.parse(entry);
    return {
      month: monthKey(parsed.month),
      count: parsed.count,
      version: parsed.version,
      updatedAt: parsed.updated_at,
    };
  });
}

export function createSupabaseAdoptionImpactRepository(
  client: SupabaseClient,
): AdoptionImpactRepository {
  return {
    list(monthKeys) {
      return listAdoptionImpactMonths(client, monthKeys);
    },

    systemCounts(months: TrailingMonth[]) {
      return countAdoptionMonths(client, months);
    },

    async save({ actorUserId, month, count, expectedVersion }) {
      const { data, error } = await client.rpc("upsert_adoption_impact_month_with_audit", {
        p_actor_user_id: actorUserId,
        p_month: `${month}-01`,
        p_count: count,
        p_expected_version: expectedVersion,
      });
      if (error) throwRepositoryError(error);
      return value(data);
    },

    async clear({ actorUserId, month, expectedVersion }) {
      const { data, error } = await client.rpc("delete_adoption_impact_month_with_audit", {
        p_actor_user_id: actorUserId,
        p_month: `${month}-01`,
        p_expected_version: expectedVersion,
      });
      if (error) throwRepositoryError(error);
      return value(data);
    },
  };
}
