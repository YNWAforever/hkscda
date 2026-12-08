import type { SupabaseClient } from "@supabase/supabase-js";

import { listAdoptionImpactMonths } from "../adoptionImpact/repository.server";
import { countAdoptionMonths } from "./adoptionMonthlyCounts.server";
import { trailingMonths } from "./publicImpact";
import type { SpeciesTotals } from "./publicImpact";

const SPECIES_TOTALS_FETCH_LIMIT = 5000;

/**
 * Product rule (2026-11-25): an adoption later returned (record_adoption_return_with_audit sets
 * `successful_adoption.returned_at`) is not a public "adopted" outcome. Every public count and
 * trend reads only unreturned rows; a re-homing after a return is its own, counted row.
 */
const RETURNED_AT = "returned_at";

async function countRows(
  query: PromiseLike<{ count: number | null; error: { message: string } | null }>,
): Promise<number> {
  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
}

export async function getAdoptionLifetimeTotal(client: SupabaseClient): Promise<number> {
  return countRows(
    client
      .from("successful_adoption")
      .select("id", { count: "exact", head: true })
      .is(RETURNED_AT, null),
  );
}

export async function getAdoptionSpeciesTotals(client: SupabaseClient): Promise<SpeciesTotals> {
  const { count: totalRows, error: countError } = await client
    .from("successful_adoption")
    .select("id", { count: "exact", head: true })
    .is(RETURNED_AT, null);
  if (countError) throw countError;
  if ((totalRows ?? 0) > SPECIES_TOTALS_FETCH_LIMIT) {
    throw new Error(
      `successful_adoption has ${totalRows} rows, exceeding the ${SPECIES_TOTALS_FETCH_LIMIT}-row fetch limit for species totals`,
    );
  }

  const { data, error } = await client
    .from("successful_adoption")
    .select("animal_id")
    .is(RETURNED_AT, null)
    .limit(SPECIES_TOTALS_FETCH_LIMIT);
  if (error) throw error;

  const animalIds = (data ?? []).map((row) => (row as { animal_id: string }).animal_id);
  if (animalIds.length === 0) return { cat: 0, dog: 0 };

  const uniqueIds = Array.from(new Set(animalIds));
  const { data: animalRows, error: animalError } = await client
    .from("animals")
    .select("id, type")
    .in("id", uniqueIds);
  if (animalError) throw animalError;

  const typeById = new Map(
    (animalRows ?? []).map((row) => {
      const r = row as { id: string; type: string };
      return [r.id, r.type];
    }),
  );

  const totals: SpeciesTotals = { cat: 0, dog: 0 };
  for (const animalId of animalIds) {
    const type = typeById.get(animalId);
    if (type === "cat") totals.cat += 1;
    else if (type === "dog") totals.dog += 1;
  }
  return totals;
}

export async function getAdoptionMonthlyCounts(
  client: SupabaseClient,
  now: Date,
): Promise<Record<string, number>> {
  return countAdoptionMonths(client, trailingMonths(now));
}

/** The association-provided figures for the supplied months, keyed `YYYY-MM`. */
export async function getManualAdoptionMonthlyCounts(
  client: SupabaseClient,
  monthKeys: string[],
): Promise<Record<string, number>> {
  const rows = await listAdoptionImpactMonths(client, monthKeys);
  return Object.fromEntries(rows.map((row) => [row.month, row.count]));
}
