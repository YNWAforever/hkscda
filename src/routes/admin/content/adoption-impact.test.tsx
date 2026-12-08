import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

test("the historical figures page is a protected content route", () => {
  const source = readFileSync(
    join(process.cwd(), "src/routes/admin/content/adoption-impact.tsx"),
    "utf8",
  );
  expect(source).toContain('createFileRoute("/admin/content/adoption-impact")');
  expect(source).toContain('requireAdminPageAccess("contentManagement", context.queryClient)');
  expect(source).toContain("<AdoptionImpactManagement />");
  expect(source).toContain('<AdminLayout activeSection="content">');
});
