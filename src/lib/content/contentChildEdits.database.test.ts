import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { SQL } from "bun";

/**
 * Real-database acceptance for the two in-place child editors (UX round 2, #8/#9). It only runs
 * against an explicitly configured, disposable loopback database, exactly like the other CMS
 * integration tests: never the shared legacy local stack.
 */
const databaseUrl = process.env.CMS_LIFECYCLE_TEST_DATABASE_URL;
const enabled = Boolean(databaseUrl) && process.env.CMS_LIFECYCLE_TEST_ALLOW_LOCAL_FIXTURES === "1";
if (databaseUrl) {
  const target = new URL(databaseUrl);
  if (target.search || target.hash)
    throw new Error("CMS child edit URL must not contain connection-routing overrides");
  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
    !["postgres:", "postgresql:"].includes(target.protocol)
  ) {
    throw new Error(
      "CMS child edit integration requires an explicitly configured loopback Postgres target",
    );
  }
}

type MutationResult = {
  content_id: string;
  revision_id: string;
  version: number;
  child_id?: string;
};
type Row = Record<string, unknown>;

const actor = crypto.randomUUID();
const outsider = crypto.randomUUID();
const createdIds: string[] = [];
let db: SQL;

async function createFixture(): Promise<MutationResult> {
  const [row] = await db`
    select public.create_content_revision_with_audit(
      ${actor}::uuid,
      ${{
        slug: `cms-child-${crypto.randomUUID()}`,
        type: "event",
        title: "Synthetic child edit fixture",
        summary: "Disposable local CMS child update/media edit fixture",
      }}::jsonb
    ) as result`;
  const result = row.result as MutationResult;
  createdIds.push(result.content_id);
  return result;
}

async function mutate(
  contentId: string,
  expectedVersion: number,
  operation: string,
  values: Record<string, unknown>,
): Promise<MutationResult> {
  const [row] = await db`
    select public.mutate_content_revision_with_audit(
      ${actor}::uuid, ${contentId}::uuid, ${expectedVersion}, ${operation}, ${values}::jsonb
    ) as result`;
  return row.result as MutationResult;
}

async function revisionCount(contentId: string): Promise<number> {
  const [row] =
    await db`select count(*)::int as count from public.content_revision where content_item_id=${contentId}::uuid`;
  return Number(row.count);
}

async function currentVersion(contentId: string): Promise<number> {
  const [row] = await db`select version from public.content_item where id=${contentId}::uuid`;
  return Number(row.version);
}

async function expectRefusal(promise: PromiseLike<unknown>) {
  let rejected = false;
  try {
    await promise;
  } catch {
    rejected = true;
  }
  expect(rejected).toBe(true);
}

describe.skipIf(!enabled)("CMS child record edits isolated database acceptance", () => {
  beforeAll(async () => {
    db = new SQL(databaseUrl!, { max: 4 });
    await db`insert into auth.users(id,email) values(${actor}::uuid,${`cms-child-${actor}@example.invalid`})`;
    await db`insert into public.admin_user(auth_user_id,email,role,status) values(${actor}::uuid,${`cms-child-${actor}@example.test`},'staff','active')`;
    await db`insert into auth.users(id,email) values(${outsider}::uuid,${`cms-child-${outsider}@example.invalid`})`;
  });

  afterAll(async () => {
    if (!db) return;
    for (const id of createdIds) {
      await db`delete from public.editorial_content_review where entity_kind='content' and entity_id=${id}::uuid`;
      await db`delete from public.content_publish_request where content_item_id=${id}::uuid`;
      await db`update public.content_item set status='draft',published_slug=null,published_revision_id=null,draft_revision_id=null where id=${id}::uuid`;
      await db`delete from public.content_item where id=${id}::uuid`;
    }
    for (const id of [actor, outsider]) {
      await db`delete from public.audit_log where actor_user_id=${id}::uuid`;
      await db`delete from public.admin_user where auth_user_id=${id}::uuid`;
      await db`delete from auth.users where id=${id}::uuid`;
    }
    await db.close();
  });

  test("corrects one update's text, time and visibility without touching the other updates", async () => {
    const item = await createFixture();
    const first = await mutate(item.content_id, item.version, "create_update", {
      kind: "general",
      title: "Saturday open day",
      body: "Doors open at ten.",
      occurredAt: "2026-12-12T02:00:00.000Z",
      visibility: "public",
    });
    const second = await mutate(item.content_id, first.version, "create_update", {
      kind: "care",
      title: "Other update",
      body: "Keep me",
      occurredAt: "2026-12-13T02:00:00.000Z",
      visibility: "public",
    });

    const edited = await mutate(item.content_id, second.version, "edit_update", {
      updateId: first.child_id,
      body: "Doors open at eleven.",
      occurredAt: "2026-12-12T03:00:00.000Z",
      visibility: "internal",
    });

    expect(edited.version).toBe(second.version + 1);
    const rows = (await db`
      select id, body, visibility, occurred_at from public.story_update
      where content_item_id=${item.content_id}::uuid order by occurred_at, id`) as Row[];
    expect(rows).toHaveLength(2);
    const editedRow = rows.find((row) => row.id === first.child_id) ?? {};
    const untouchedRow = rows.find((row) => row.id === second.child_id) ?? {};
    expect(editedRow.body).toBe("Doors open at eleven.");
    expect(editedRow.visibility).toBe("internal");
    expect(new Date(editedRow.occurred_at as string).toISOString()).toBe(
      "2026-12-12T03:00:00.000Z",
    );
    expect(untouchedRow.body).toBe("Keep me");
    expect(untouchedRow.visibility).toBe("public");

    // The edit is a normal versioned revision with the corrected snapshot, plus an audit row.
    // Creation itself is revision 1, the two updates are 2-3, and the in-place edit is 4.
    expect(await revisionCount(item.content_id)).toBe(4);
    const [snapshot] = await db`
      select authoring_snapshot from public.content_revision
      where content_item_id=${item.content_id}::uuid and version=${edited.version}`;
    const snapshotUpdate = (
      snapshot.authoring_snapshot as { updates: Array<{ id: string; body: string }> }
    ).updates.find((candidate) => candidate.id === first.child_id);
    expect(snapshotUpdate?.body).toBe("Doors open at eleven.");
    const [audit] = await db`
      select action from public.audit_log
      where actor_user_id=${actor}::uuid and entity_id=${item.content_id}::text
        and action='content.edit_update'`;
    expect(audit?.action).toBe("content.edit_update");
  });

  test("stale updates are refused by the version fence without any partial write", async () => {
    const item = await createFixture();
    const created = await mutate(item.content_id, item.version, "create_update", {
      kind: "general",
      title: "Fence fixture",
      occurredAt: "2026-12-12T02:00:00.000Z",
      visibility: "public",
    });
    const before = await currentVersion(item.content_id);
    const revisionsBefore = await revisionCount(item.content_id);
    await expectRefusal(
      mutate(item.content_id, item.version, "edit_update", {
        updateId: created.child_id,
        body: "stale write",
      }),
    );
    expect(await currentVersion(item.content_id)).toBe(before);
    expect(await revisionCount(item.content_id)).toBe(revisionsBefore);
  });

  test("an empty edit or a child from another item creates no audit entry or revision", async () => {
    const item = await createFixture();
    const other = await createFixture();
    const update = await mutate(other.content_id, other.version, "create_update", {
      kind: "general",
      title: "Other update",
      occurredAt: "2026-12-12T02:00:00.000Z",
      visibility: "public",
    });
    const photo = await mutate(other.content_id, update.version, "create_media", {
      storageBucket: "content-media",
      storagePath: `${other.content_id}/other.jpg`,
      altText: "Other photo",
    });
    for (const [operation, values] of [
      ["edit_update", { updateId: update.child_id, body: "Wrong parent" }],
      ["edit_media", { mediaId: photo.child_id, altText: "Wrong parent" }],
    ] as const)
      await expectRefusal(mutate(item.content_id, item.version, operation, values));
    await expectRefusal(
      mutate(other.content_id, photo.version, "edit_update", { updateId: update.child_id }),
    );
    await expectRefusal(
      mutate(other.content_id, photo.version, "edit_media", { mediaId: photo.child_id }),
    );
    expect(await currentVersion(item.content_id)).toBe(item.version);
    expect(await currentVersion(other.content_id)).toBe(photo.version);
    expect(await revisionCount(item.content_id)).toBe(1);
    expect(await revisionCount(other.content_id)).toBe(3);
    const [audit] =
      await db`select count(*)::int as total from public.audit_log where actor_user_id=${actor}::uuid and entity_id in (${item.content_id}::text,${other.content_id}::text) and action in ('content.edit_update','content.edit_media')`;
    expect(audit.total).toBe(0);
  });

  test("corrects one photo's alt text and caption while its id, file and count stay the same", async () => {
    const item = await createFixture();
    const mediaOne = await mutate(item.content_id, item.version, "create_media", {
      storageBucket: "content-media",
      storagePath: `${item.content_id}/first.jpg`,
      altText: "First photo",
      caption: "Old caption",
    });
    const mediaTwo = await mutate(item.content_id, mediaOne.version, "create_media", {
      storageBucket: "content-media",
      storagePath: `${item.content_id}/second.jpg`,
      altText: "Second photo",
    });

    const [original] =
      await db`select id, storage_path from public.content_media where id=${mediaOne.child_id}::uuid`;
    const edited = await mutate(item.content_id, mediaTwo.version, "edit_media", {
      mediaId: mediaOne.child_id,
      altText: "First photo, corrected",
      caption: "Corrected caption",
    });
    expect(edited.version).toBe(mediaTwo.version + 1);

    const rows = (await db`
      select id, storage_path, storage_bucket, alt_text, caption from public.content_media
      where content_item_id=${item.content_id}::uuid order by sort_order, created_at, id`) as Row[];
    expect(rows).toHaveLength(2);
    const corrected = rows.find((row) => row.id === mediaOne.child_id) ?? {};
    expect(corrected.id).toBe(original.id);
    expect(corrected.storage_path).toBe(original.storage_path);
    expect(corrected.storage_bucket).toBe("content-media");
    expect(corrected.alt_text).toBe("First photo, corrected");
    expect(corrected.caption).toBe("Corrected caption");
    const [audit] = await db`
      select action from public.audit_log
      where actor_user_id=${actor}::uuid and entity_id=${item.content_id}::text
        and action='content.edit_media'`;
    expect(audit?.action).toBe("content.edit_media");
  });

  test("keeps exactly one cover and clears it without a re-upload", async () => {
    const item = await createFixture();
    const mediaOne = await mutate(item.content_id, item.version, "create_media", {
      storageBucket: "content-media",
      storagePath: `${item.content_id}/first.jpg`,
      altText: "First photo",
    });
    const mediaTwo = await mutate(item.content_id, mediaOne.version, "create_media", {
      storageBucket: "content-media",
      storagePath: `${item.content_id}/second.jpg`,
      altText: "Second photo",
      isCover: true,
    });

    const withFirstCover = await mutate(item.content_id, mediaTwo.version, "edit_media", {
      mediaId: mediaOne.child_id,
      isCover: true,
    });
    const coverRows = (await db`
      select id, is_cover from public.content_media
      where content_item_id=${item.content_id}::uuid and is_cover`) as Row[];
    expect(coverRows.map((row) => row.id)).toEqual([mediaOne.child_id]);
    const [itemAfterCover] =
      await db`select cover_media_id from public.content_item where id=${item.content_id}::uuid`;
    expect(itemAfterCover.cover_media_id).toBe(mediaOne.child_id);

    // Clearing the selected cover must also clear a flag left by an older upload, or it resurfaces.
    await db`update public.content_media set is_cover=true where id=${mediaTwo.child_id}::uuid`;
    await mutate(item.content_id, withFirstCover.version, "edit_media", {
      mediaId: mediaOne.child_id,
      isCover: false,
    });
    const coverRowsAfter = (await db`
      select id from public.content_media
      where content_item_id=${item.content_id}::uuid and is_cover`) as Row[];
    expect(coverRowsAfter).toHaveLength(0);
    const [itemAfterClear] =
      await db`select cover_media_id from public.content_item where id=${item.content_id}::uuid`;
    expect(itemAfterClear.cover_media_id).toBeNull();
  });

  test("keeps the published snapshot unchanged while an authoring edit adds a revision", async () => {
    const item = await createFixture();
    const update = await mutate(item.content_id, item.version, "create_update", {
      kind: "general",
      title: "Published update",
      body: "Published text",
      occurredAt: "2026-12-12T02:00:00.000Z",
      visibility: "public",
    });
    const media = await mutate(item.content_id, update.version, "create_media", {
      storageBucket: "content-media",
      storagePath: `${item.content_id}/published-cover.jpg`,
      altText: "Published cover",
      isCover: true,
    });
    const [revision] = await db`
      select id from public.content_revision
      where content_item_id=${item.content_id}::uuid and version=${media.version}`;
    // Publishing is gated on an explicit per-revision editorial approval; the scratch database
    // fixture grants it so the test can prove an authoring edit leaves the published snapshot alone.
    await db`
      insert into public.editorial_content_review(
        entity_kind, entity_id, revision_key, classification, evidence, reviewed_by
      ) values(
        'content', ${item.content_id}::uuid, ${revision.id as string}, 'approved',
        'Synthetic isolated child-edit fixture review', ${actor}::uuid
      )`;
    const idempotencyKey = `child-edit-publish-${crypto.randomUUID()}`;
    const [published] = await db`
      select public.publish_content_revision(
        ${actor}::uuid, ${item.content_id}::uuid, ${revision.id}::uuid, ${media.version},
        ${idempotencyKey}
      ) as result`;
    const publishedVersion = Number((published.result as MutationResult).version);
    const [before] = await db`
      select published_revision_id, published_slug, published_at
      from public.content_item where id=${item.content_id}::uuid`;
    const [publishedSnapshotBefore] = await db`
      select public_snapshot from public.content_revision
      where id=${(before.published_revision_id as string) ?? ""}::uuid`;

    const edited = await mutate(item.content_id, publishedVersion, "edit_update", {
      updateId: update.child_id,
      body: "Corrected after publish",
    });

    const [after] = await db`
      select published_revision_id, published_slug, published_at
      from public.content_item where id=${item.content_id}::uuid`;
    expect(after.published_revision_id).toBe(before.published_revision_id);
    expect(after.published_slug).toBe(before.published_slug);
    expect(new Date(after.published_at as string).toISOString()).toBe(
      new Date(before.published_at as string).toISOString(),
    );
    // The authoring snapshot carries the correction; the public snapshot readers see does not.
    const [latest] = await db`
      select authoring_snapshot from public.content_revision
      where content_item_id=${item.content_id}::uuid and version=${edited.version}`;
    const corrected = (
      latest.authoring_snapshot as { updates: Array<{ id: string; body: string }> }
    ).updates.find((candidate) => candidate.id === update.child_id);
    expect(corrected?.body).toBe("Corrected after publish");
    const [publishedSnapshotAfter] = await db`
      select public_snapshot from public.content_revision
      where id=${after.published_revision_id}::uuid`;
    expect(publishedSnapshotAfter.public_snapshot).toEqual(publishedSnapshotBefore.public_snapshot);
    const publishedUpdate = (
      publishedSnapshotAfter.public_snapshot as {
        updates: Array<{ id: string; body: string }>;
      }
    ).updates.find((candidate) => candidate.id === update.child_id);
    expect(publishedUpdate?.body).toBe("Published text");
  });

  test("removes only the selected draft link with a versioned audit and preserves publication", async () => {
    const item = await createFixture();
    const other = await createFixture();
    const activityId = crypto.randomUUID();
    await db`insert into public.volunteer_activity(id,type,title,starts_at,location,capacity) values(${activityId}::uuid,'cleaning_day','Synthetic activity',now(),'Test shelter',1)`;
    try {
      const cover = await mutate(item.content_id, item.version, "create_media", {
        storageBucket: "content-media",
        storagePath: `${item.content_id}/cover.jpg`,
        altText: "Cover",
        isCover: true,
      });
      const values = {
        linkedType: "volunteer_activity",
        linkedId: activityId,
        relationship: "volunteer_context",
      };
      const linked = await mutate(item.content_id, cover.version, "create_link", values);
      await db`insert into public.editorial_content_review(entity_kind,entity_id,revision_key,classification,evidence,reviewed_by) values('content',${item.content_id}::uuid,${linked.revision_id},'approved','Local synthetic link review',${actor}::uuid)`;
      const [publication] =
        await db`select public.publish_content_revision(${actor}::uuid,${item.content_id}::uuid,${linked.revision_id}::uuid,${linked.version},${crypto.randomUUID()}) as result`;
      const published = publication.result as MutationResult;
      const snapshot = () =>
        db`select published_revision_id, public_snapshot from public.content_item i join public.content_revision r on r.id=i.published_revision_id where i.id=${item.content_id}::uuid`;
      const before = await snapshot();
      const unlink = (user: string, id: string, version: number) =>
        db`select public.remove_content_link_with_audit(${user}::uuid,${id}::uuid,${version},${linked.child_id!}::uuid) as result`;
      const count = await revisionCount(item.content_id);
      await expectRefusal(unlink(outsider, item.content_id, published.version));
      await expectRefusal(unlink(actor, other.content_id, other.version));
      await expectRefusal(unlink(actor, item.content_id, linked.version));
      expect(await revisionCount(item.content_id)).toBe(count);
      const [removed] = await unlink(actor, item.content_id, published.version);
      expect(removed.result).toMatchObject({
        child_id: linked.child_id,
        version: published.version + 1,
      });
      await expectRefusal(unlink(actor, item.content_id, published.version + 1));
      expect(await revisionCount(item.content_id)).toBe(count + 1);
      const [revision] =
        await db`select authoring_snapshot,operation from public.content_revision where id=${removed.result.revision_id}::uuid`;
      expect(revision.operation).toBe("remove_link");
      expect(revision.authoring_snapshot.links).toEqual([]);
      expect(await snapshot()).toEqual(before);
      const logs =
        await db`select detail from public.audit_log where actor_user_id=${actor}::uuid and entity_id=${item.content_id} and action='content.remove_link'`;
      expect(logs).toHaveLength(1);
      expect(logs[0].detail).toMatchObject({
        child_id: linked.child_id,
        linked_id: activityId,
        revision_id: removed.result.revision_id,
      });
      const [activity] =
        await db`select title from public.volunteer_activity where id=${activityId}::uuid`;
      expect(activity.title).toBe("Synthetic activity");
      const corrected = await mutate(item.content_id, published.version + 1, "create_link", {
        ...values,
        relationship: "other",
      });
      expect(corrected.child_id).not.toBe(linked.child_id);
    } finally {
      await db`delete from public.volunteer_activity where id=${activityId}::uuid`;
    }
  });

  test("refuses an internal-cover combination atomically with no partial write", async () => {
    const item = await createFixture();
    const update = await mutate(item.content_id, item.version, "create_update", {
      kind: "general",
      title: "Public update",
      occurredAt: "2026-12-12T02:00:00.000Z",
      visibility: "public",
    });
    const media = await mutate(item.content_id, update.version, "create_media", {
      storyUpdateId: update.child_id,
      storageBucket: "content-media",
      storagePath: `${item.content_id}/cover.jpg`,
      altText: "Cover photo",
      isCover: true,
    });

    // Making the covered update internal must not partially flip visibility/version.
    const versionBeforeRefusal = await currentVersion(item.content_id);
    const revisionsBeforeRefusal = await revisionCount(item.content_id);
    await expectRefusal(
      mutate(item.content_id, media.version, "edit_update", {
        updateId: update.child_id,
        visibility: "internal",
      }),
    );
    expect(await currentVersion(item.content_id)).toBe(versionBeforeRefusal);
    expect(await revisionCount(item.content_id)).toBe(revisionsBeforeRefusal);
    const [stillPublic] =
      await db`select visibility from public.story_update where id=${update.child_id}::uuid`;
    expect(stillPublic.visibility).toBe("public");

    // Older uploads left the first photo flagged after another became the selected cover.
    const replacement = await mutate(item.content_id, versionBeforeRefusal, "create_media", {
      storageBucket: "content-media",
      storagePath: `${item.content_id}/replacement.jpg`,
      altText: "Current cover",
      isCover: true,
    });
    const internal = await mutate(item.content_id, replacement.version, "edit_update", {
      updateId: update.child_id,
      visibility: "internal",
    });
    await expectRefusal(
      mutate(item.content_id, internal.version, "edit_media", {
        mediaId: media.child_id,
        isCover: true,
      }),
    );
    const [internalRow] =
      await db`select visibility from public.story_update where id=${update.child_id}::uuid`;
    expect(internalRow.visibility).toBe("internal");
    const [coverRow] =
      await db`select is_cover from public.content_media where id=${media.child_id}::uuid`;
    expect(coverRow.is_cover).toBe(false);
    const [itemRow] =
      await db`select cover_media_id from public.content_item where id=${item.content_id}::uuid`;
    expect(itemRow.cover_media_id).toBe(replacement.child_id);
  });

  test("requires an active staff or admin actor", async () => {
    const item = await createFixture();
    const created = await mutate(item.content_id, item.version, "create_update", {
      kind: "general",
      title: "Permission fixture",
      occurredAt: "2026-12-12T02:00:00.000Z",
      visibility: "public",
    });
    let rejected = false;
    try {
      await db`
        select public.mutate_content_revision_with_audit(
          ${outsider}::uuid, ${item.content_id}::uuid, ${created.version}, 'edit_update',
          ${{ updateId: created.child_id, body: "not allowed" }}::jsonb
        )`;
    } catch {
      rejected = true;
    }
    expect(rejected).toBe(true);
    const [row] = await db`select body from public.story_update where id=${created.child_id}::uuid`;
    expect(row.body).toBeNull();
  });
});
