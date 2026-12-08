import type { SupabaseClient } from "@supabase/supabase-js";

import { createSupabaseServiceClient } from "../donations/supabase.server";
import {
  getAdoptionLifetimeTotal,
  getAdoptionMonthlyCounts,
  getAdoptionSpeciesTotals,
  getManualAdoptionMonthlyCounts,
} from "./publicImpactRepository.server";
import { buildAdoptionImpactReport, trailingMonths } from "./publicImpact";
import type { AdoptionImpactReport, SpeciesTotals } from "./publicImpact";

type ClientFactory = () => SupabaseClient;

export async function loadAdoptionImpactReport(
  now: Date,
  createClient: ClientFactory = createSupabaseServiceClient,
): Promise<AdoptionImpactReport> {
  const client = createClient();
  const months = trailingMonths(now);
  const [total, monthlyCounts, manualCounts] = await Promise.all([
    getAdoptionLifetimeTotal(client),
    getAdoptionMonthlyCounts(client, now),
    getManualAdoptionMonthlyCounts(
      client,
      months.map((month) => month.month),
    ),
  ]);
  return buildAdoptionImpactReport({ total, monthlyCounts, manualCounts, now });
}

export async function loadAdoptionSpeciesTotals(
  createClient: ClientFactory = createSupabaseServiceClient,
): Promise<SpeciesTotals> {
  return getAdoptionSpeciesTotals(createClient());
}
