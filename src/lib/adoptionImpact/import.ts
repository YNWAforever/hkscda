import { z } from "zod";

const count = z.number().int().min(0).max(100000);

export const adoptionImportRowSchema = z
  .object({
    month: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/),
    catCount: count,
    dogCount: count,
  })
  .strict();

export const adoptionImportBatchSchema = z
  .object({
    rows: z
      .array(
        adoptionImportRowSchema.extend({
          expectedVersion: z.number().int().min(0).max(2147483647),
        }),
      )
      .min(1)
      .max(120),
  })
  .strict();

export type AdoptionImportRow = z.infer<typeof adoptionImportRowSchema>;
export type AdoptionImportPreview = AdoptionImportRow & {
  current: { count: number; catCount: number | null; dogCount: number | null } | null;
  expectedVersion: number;
  change: "new" | "update" | "unchanged";
};
export type AdoptionImportHistoryRow = {
  month: string;
  count: number;
  catCount: number | null;
  dogCount: number | null;
};

export const ADOPTION_IMPORT_MAX_CHARS = 24000;

export function parseAdoptionImportCsv(text: string): AdoptionImportRow[] {
  if (text.length > ADOPTION_IMPORT_MAX_CHARS) throw new Error("CSV exceeds size limit");
  const lines = text
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r\n|\n|\r/);
  const cells = (line: string) =>
    line.split(",").map((cell) => cell.trim().replace(/^"([^"]*)"$/, "$1"));
  const header = cells(lines.shift() ?? "").join(",");
  if (header !== "month,cat_count,dog_count" && header !== "month,cat_count,dog_count,total") {
    throw new Error("Invalid CSV header");
  }
  const hasTotal = header.endsWith(",total");
  if (lines.length === 0 || lines.length > 120) throw new Error("Invalid number of months");

  const months = new Set<string>();
  return lines.map((line, index) => {
    const fields = cells(line);
    const [month, cats, dogs, total] = fields;
    const parsed = adoptionImportRowSchema.safeParse({
      month,
      catCount: /^\d+$/.test(cats ?? "") ? Number(cats) : NaN,
      dogCount: /^\d+$/.test(dogs ?? "") ? Number(dogs) : NaN,
    });
    if (
      fields.length !== (hasTotal ? 4 : 3) ||
      !parsed.success ||
      parsed.data.catCount + parsed.data.dogCount > 100000 ||
      (hasTotal &&
        (!/^\d+$/.test(total ?? "") ||
          Number(total) !== parsed.data.catCount + parsed.data.dogCount)) ||
      months.has(month)
    ) {
      throw new Error(`Invalid CSV row ${index + 2}`);
    }
    months.add(month);
    return parsed.data;
  });
}
