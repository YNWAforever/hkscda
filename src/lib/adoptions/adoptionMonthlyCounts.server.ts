import type { SupabaseClient } from "@supabase/supabase-js";

import type { TrailingMonth } from "./publicImpact";

/**
 * Counts unreturned successful adoptions for the supplied Hong Kong months. Shared by the
 * public impact report and the admin figure editor so both read the same baseline.
 */
export async function countAdoptionMonths(
  client: SupabaseClient,
  months: TrailingMonth[],
): Promise<Record<string, number>> {
  const counts = await Promise.all(
    months.map(async (month) => {
      const { count, error } = await client
        .from("successful_adoption")
        .select("id", { count: "exact", head: true })
        .is("returned_at", null)
        .gte("approval_date", month.start)
        .lt("approval_date", month.end);
      if (error) throw error;
      return count ?? 0;
    }),
  );
  return Object.fromEntries(months.map((month, index) => [month.month, counts[index]]));
}
