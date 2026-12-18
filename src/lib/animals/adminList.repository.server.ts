import type { SupabaseClient } from "@supabase/supabase-js";
import { adminListSearchSchema } from "./adminListState";
import { adminAnimalFilter } from "./adminCatalogue";
import { isRangeNotSatisfiable } from "../postgrestRange";
import { quotedContainsOperand } from "../postgrestLike";
import type { Animal } from "../../types/animal";
export const ANIMAL_ADMIN_SUMMARY_COLUMNS =
  "id,type,name,name_en,gender,age,age_en,status,adoption_eligible,sponsorship_eligible,retired_at,publication_state,image_url,created_at,updated_at,code:public_profile->>code,birthday:public_profile->>birthday";
const attentionColumns = {
  photo: "needs_photo",
  framing: "needs_framing",
  profile: "needs_profile",
  publish: "needs_publish_review",
} as const;
const attentionEntries = Object.entries(attentionColumns) as [
  keyof typeof attentionColumns,
  (typeof attentionColumns)[keyof typeof attentionColumns],
][];
export function createAnimalAdminList(client: SupabaseClient) {
  return async (raw: unknown, missingPhoto = false) => {
    const input = adminListSearchSchema.parse(raw);
    if (!["cat", "dog", "sponsor"].includes(input.section))
      throw new Error("Invalid animal section");
    const filter = adminAnimalFilter(input.section as "cat" | "dog" | "sponsor");
    const term = input.q.trim();
    const operand = quotedContainsOperand(term);
    const { attention } = input;
    const readRange = (from: number, to: number) => {
      let query = client
        .from(attention ? "animal_admin_attention" : "animals")
        .select(
          attention
            ? `${ANIMAL_ADMIN_SUMMARY_COLUMNS},${Object.values(attentionColumns).join(",")}`
            : ANIMAL_ADMIN_SUMMARY_COLUMNS,
          { count: "exact" },
        )
        .order("created_at", { ascending: false })
        .order("id", { ascending: false });
      query =
        input.combined && missingPhoto
          ? query.in("type", ["cat", "dog"])
          : query.eq(filter.column, filter.value);
      if (!input.archived) query = query.is("retired_at", null);
      if (input.status !== "all") query = query.eq("status", input.status);
      if (missingPhoto) query = query.or("image_url.is.null,image_url.eq.");
      if (attention === "any") {
        query = query.or(
          Object.values(attentionColumns)
            .map((column) => `${column}.eq.true`)
            .join(","),
        );
      } else if (attention) {
        query = query.eq(attentionColumns[attention], true);
      }
      if (term)
        query = query.or(
          `name.ilike.${operand},name_en.ilike.${operand},public_profile->>code.ilike.${operand}` +
            (/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(term) ? `,id.eq.${term}` : ""),
        );
      return query.range(from, to);
    };
    const result = await readRange((input.page - 1) * 20, input.page * 20 - 1);
    // A page past the last row (a bookmarked page, or the last animals on it were archived)
    // is answered 416 / PGRST103 under count:"exact". It is an empty page with the current
    // total, not a failed load (BUG-18).
    if (isRangeNotSatisfiable(result.error)) {
      const first = await readRange(0, 0);
      if (first.error) throw first.error;
      return { animals: [], total: first.count ?? 0, page: input.page };
    }
    if (result.error) throw result.error;
    const rows = (result.data ?? []) as unknown as Array<
      Omit<Animal, "description" | "description_en" | "notes" | "notes_en"> & {
        code: string | null;
        birthday: string | null;
      } & Partial<Record<(typeof attentionColumns)[keyof typeof attentionColumns], boolean>>
    >;
    return {
      animals: rows.map(
        ({
          code,
          birthday,
          needs_photo,
          needs_framing,
          needs_profile,
          needs_publish_review,
          ...animal
        }) => ({
          ...animal,
          ...(attention && {
            attention: attentionEntries.flatMap(([reason, column]) => {
              const flags = { needs_photo, needs_framing, needs_profile, needs_publish_review };
              return flags[column] ? [reason] : [];
            }),
          }),
          description: null,
          description_en: null,
          notes: null,
          notes_en: null,
          public_profile: {
            code,
            birthday,
            neutered: null,
            suitability: null,
            personality: null,
            health: null,
            story: null,
            recordDate: null,
          },
        }),
      ),
      total: result.count ?? 0,
      page: input.page,
    };
  };
}
