import { describe, expect, test } from "bun:test";

const path = "supabase/migrations/20261208150000_main_image_focal_point.sql";

describe("main animal photo focal point migration", () => {
  test("adds bounded focal columns and exposes them to public readers", async () => {
    const sql = await Bun.file(path).text();
    expect(sql).toContain("add column if not exists image_focal_x integer not null default 50");
    expect(sql).toContain("add column if not exists image_focal_y integer not null default 50");
    expect(sql).toContain("check (image_focal_x between 0 and 100)");
    expect(sql).toContain("check (image_focal_y between 0 and 100)");
    expect(sql).toContain(
      "grant select (image_focal_x, image_focal_y) on public.animals to anon, authenticated",
    );
  });

  test("carries the crop through draft save and publish, rejecting an invalid value", async () => {
    const sql = await Bun.file(path).text();
    expect(sql).toContain("coalesce((b->>'image_focal_x')::int, 50)");
    expect(sql).toContain("coalesce((b->>'image_focal_y')::int, 50)");
    expect(sql).toContain("image_focal_x = coalesce((b->>'image_focal_x')::int, 50)");
    expect(sql).toContain("image_focal_y = coalesce((b->>'image_focal_y')::int, 50)");
    expect(sql).toContain("image_focal_x' and coalesce(b->>'image_focal_x', '') !~");
    expect(sql).toContain("image_focal_y' and coalesce(b->>'image_focal_y', '') !~");
    expect(sql).toContain(
      "revoke all on function public.animal_publication_command(uuid, jsonb) from public, anon, authenticated",
    );
    expect(sql).toContain(
      "grant execute on function public.animal_publication_command(uuid, jsonb) to service_role",
    );
  });

  test("returns the crop position from the public listing projection", async () => {
    const sql = await Bun.file(path).text();
    expect(sql).toContain("'image_focal_x', a.image_focal_x");
    expect(sql).toContain("'image_focal_y', a.image_focal_y");
    expect(sql).toContain("grant execute on function public.public_animal_listing_page(jsonb)");
  });
});
