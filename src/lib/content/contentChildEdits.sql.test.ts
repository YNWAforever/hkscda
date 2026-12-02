import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "bun:test";

const migration = readFileSync(
  join(process.cwd(), "supabase/migrations/20261202100000_content_child_edits.sql"),
  "utf8",
).replace(/\r\n?/g, "\n");

describe("content child edit migration (UX round 2, #8/#9)", () => {
  test("extends the single version-fenced, revision-snapshotting, audited mutation", () => {
    expect(migration).toContain(
      "create or replace function public.mutate_content_revision_with_audit(",
    );
    expect(migration).toContain("if item.version is distinct from p_expected_version");
    expect(migration).toContain("private.insert_content_revision(");
    expect(migration).toContain("insert into public.audit_log(");
    expect(migration).toContain("security invoker");
    expect(migration).toContain("set search_path = public, pg_temp");
    expect(migration).toContain(
      "grant execute on function public.mutate_content_revision_with_audit(uuid,uuid,integer,text,jsonb) to service_role;",
    );
  });

  test("keeps every existing authoring operation unchanged", () => {
    for (const operation of [
      "archive",
      "save_content",
      "upsert_profile",
      "create_update",
      "create_media",
      "create_link",
    ]) {
      expect(migration).toContain(`p_operation = '${operation}'`);
    }
  });

  test("edits one existing update by sparse keys only, and never the whole row", () => {
    expect(migration).toContain("p_operation = 'edit_update'");
    expect(migration).toContain("where id = (p_values->>'updateId')::uuid");
    expect(migration).toContain("and content_item_id = p_content_id");
    expect(migration).toContain("and is_authoring_active");
    // A sparse delta: only a key the caller sent changes its column.
    for (const field of ["kind", "title", "body", "occurredAt", "visibility"]) {
      expect(migration).toContain(`case when p_values ? '${field}'`);
    }
    expect(migration).not.toContain("should_generate_adopter_drafts =");
  });

  test("edits one existing photo's alt/caption/cover without touching the file", () => {
    expect(migration).toContain("p_operation = 'edit_media'");
    expect(migration).toContain("where id = (p_values->>'mediaId')::uuid");
    expect(migration).toContain("case when p_values ? 'altText'");
    expect(migration).toContain("case when p_values ? 'caption'");
    // No re-upload: the edit branch never changes a stored path/bucket, inserts or deletes media.
    const editMediaBranch = migration.slice(
      migration.indexOf("p_operation = 'edit_media'"),
      migration.indexOf("elsif p_operation = 'create_media'"),
    );
    expect(editMediaBranch).not.toMatch(/\bstorage_path\s*=/);
    expect(editMediaBranch).not.toMatch(/\bstorage_bucket\s*=/);
    expect(editMediaBranch).not.toMatch(/delete\s+from\s+public\.content_media/i);
    expect(editMediaBranch).not.toMatch(/insert\s+into\s+public\.content_media/i);
  });

  test("keeps cover uniqueness server side", () => {
    expect(migration).toContain(
      "update public.content_media set is_cover = false, updated_at = now()",
    );
    expect(migration).toContain(
      "where content_item_id = p_content_id and id <> child_media.id and is_cover;",
    );
    expect(migration).toContain("update public.content_item set cover_media_id = child_media.id");
    expect(migration).toContain("update public.content_item set cover_media_id = null");
  });

  test("refuses an internal-cover combination atomically with the actionable message", () => {
    // Both directions: making a covered update internal, and covering an internal update's photo.
    expect(
      migration.match(
        /raise exception 'Internal update media cannot be a cover' using errcode = '23514'/g,
      ),
    ).toHaveLength(2);
    expect(migration).toContain(
      "if p_values ? 'visibility' and p_values->>'visibility' = 'internal'",
    );
    expect(migration).toContain(
      "where update_row.id = child_media.story_update_id and update_row.visibility = 'internal'",
    );
  });
});
