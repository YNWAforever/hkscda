import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { trailingMonths } from "../adoptions/publicImpact";
import {
  ADOPTION_IMPORT_MAX_CHARS,
  adoptionImportBatchSchema,
  parseAdoptionImportCsv,
  type AdoptionImportPreview,
} from "./import";
import { AdoptionImpactConflictError, AdoptionImpactWindowError } from "./service";

const storedRow = z.object({
  month: z.string(),
  count: z.number(),
  cat_count: z.number().nullable(),
  dog_count: z.number().nullable(),
  version: z.number(),
});
const columns = "month,count,cat_count,dog_count,version";
const previewInput = z.object({ csv: z.string().max(ADOPTION_IMPORT_MAX_CHARS) }).strict();
const importResult = z.object({ changed: z.number(), unchanged: z.number() });

export function createAdoptionImpactImport(client: SupabaseClient, now = () => new Date()) {
  const window = () => trailingMonths(now());

  return {
    async preview(input: unknown): Promise<AdoptionImportPreview[]> {
      const { csv } = previewInput.parse(input);
      let rows;
      try {
        rows = parseAdoptionImportCsv(csv);
      } catch (error) {
        throw new AdoptionImpactWindowError((error as Error).message);
      }
      const latest = window().at(-1)?.month ?? "";
      if (rows.some((row) => row.month > latest)) {
        throw new AdoptionImpactWindowError("Future adoption figures are not accepted");
      }
      const { data, error } = await client
        .from("adoption_impact_months")
        .select(columns)
        .in(
          "month",
          rows.map(({ month }) => `${month}-01`),
        );
      if (error) throw error;
      const previousByMonth = new Map(
        storedRow
          .array()
          .parse(data)
          .map((row) => [row.month.slice(0, 7), row]),
      );
      return rows.map((row) => {
        const previous = previousByMonth.get(row.month);
        return {
          ...row,
          current: previous
            ? { count: previous.count, catCount: previous.cat_count, dogCount: previous.dog_count }
            : null,
          expectedVersion: previous?.version ?? 0,
          change: !previous
            ? "new"
            : previous.cat_count === row.catCount && previous.dog_count === row.dogCount
              ? "unchanged"
              : "update",
        };
      });
    },
    async commit(actorUserId: string, input: unknown) {
      const { rows } = adoptionImportBatchSchema.parse(input);
      const { data, error } = await client.rpc("import_adoption_impact_with_audit", {
        p_actor_user_id: actorUserId,
        p_rows: rows.map((row) => ({
          month: `${row.month}-01`,
          cat_count: row.catCount,
          dog_count: row.dogCount,
          expected_version: row.expectedVersion,
        })),
      });
      if (error?.code === "23505" || error?.code === "40001") {
        throw new AdoptionImpactConflictError("Adoption figures changed since the preview");
      }
      if (error) throw error;
      return importResult.parse(data);
    },
    async history() {
      const { data, error } = await client
        .from("adoption_impact_months")
        .select(columns)
        .lt("month", `${window()[0]?.month}-01`)
        .order("month", { ascending: false })
        .limit(120);
      if (error) throw error;
      return storedRow
        .array()
        .parse(data)
        .map((row) => ({
          month: row.month.slice(0, 7),
          count: row.count,
          catCount: row.cat_count,
          dogCount: row.dog_count,
        }));
    },
  };
}
