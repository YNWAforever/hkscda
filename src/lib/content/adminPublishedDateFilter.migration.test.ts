import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";

const migrationsDir = join(process.cwd(), "supabase/migrations");

/** The text of the newest migration that (re)defines read_content_admin_summaries. */
function latestAdminSummariesDefinition() {
  const files = readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  let latest: string | null = null;
  for (const name of files) {
    const sql = readFileSync(join(migrationsDir, name), "utf8");
    const start = sql.indexOf("function public.read_content_admin_summaries(");
    if (start === -1) continue;
    const end = sql.indexOf("$$;", start);
    latest = sql.slice(start, end);
  }
  if (!latest) throw new Error("read_content_admin_summaries is not defined");
  return latest;
}

describe("admin content published-date filter", () => {
  test("bounds publishedFrom/publishedTo at Hong Kong midnight, not the session (UTC) midnight", () => {
    const definition = latestAdminSummariesDefinition();
    const from = definition.split("\n").find((line) => line.includes("'publishedFrom'"));
    const to = definition.split("\n").find((line) => line.includes("'publishedTo'"));
    expect(from).toContain("at time zone 'Asia/Hong_Kong'");
    expect(to).toContain("at time zone 'Asia/Hong_Kong'");
  });
});
