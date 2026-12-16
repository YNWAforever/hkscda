import { readFileSync } from "node:fs";
import { expect, test } from "bun:test";

import { releaseManifest } from "../operations/releaseManifest";

const sql = readFileSync("supabase/migrations/20261216140000_content_admin_page_rpc.sql", "utf8");

test("read_content_admin_page is a stable service-role-only RPC with pinned search_path", () => {
  expect(sql).toContain(
    "create or replace function public.read_content_admin_page(p_filters jsonb default '{}'::jsonb)",
  );
  expect(sql).toContain("returns jsonb language sql stable security invoker");
  expect(sql).toContain("set search_path=public,pg_temp");
  expect(sql).toContain(
    "revoke all on function public.read_content_admin_page(jsonb) from public,anon,authenticated;",
  );
  expect(sql).toContain(
    "grant execute on function public.read_content_admin_page(jsonb) to service_role;",
  );
  expect(releaseManifest).toContainEqual({
    kind: "function",
    schema: "public",
    name: "read_content_admin_page",
    feature: "content",
    required: true,
    arguments: "p_filters jsonb",
    returns: "jsonb",
    executeRoles: ["service_role"],
  });
});

test("the combined page preserves list filters, Hong Kong date bounds and summary semantics", () => {
  for (const fragment of [
    "strpos(lower(item.title||' '||coalesce(item.summary,'')),lower(p_filters->>'q'))>0",
    "at time zone 'Asia/Hong_Kong'",
    "p_filters->>'mapVisibility'",
    "p_filters->>'hasUpdate'",
    "p_filters->>'draftState'",
    "p_filters->>'animalType'",
    "p_filters->>'publicStatus'",
    "p_filters->>'rescueRegion'",
    "order by item.updated_at desc,item.id",
    "limit least(50,greatest(1,coalesce((p_filters->>'pageSize')::int,25)))",
    "count(*) filter (where item.status='published' and (p_filters->>'type' is null or item.type=p_filters->>'type'))",
    "count(*) filter (where item.status='draft' and (p_filters->>'type' is null or item.type=p_filters->>'type'))",
    "count(*) filter (where item.type='rescue_story' and (p_filters->>'status' is null or item.status=p_filters->>'status'))",
    "'summary',(select jsonb_build_object('published',published,'drafts',drafts,'rescueStories',rescue_stories) from summary)",
  ]) {
    expect(sql, fragment).toContain(fragment);
  }
});
