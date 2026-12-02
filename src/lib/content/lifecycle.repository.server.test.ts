import { describe, expect, mock, test } from "bun:test";
import { createContentLifecycleService } from "./lifecycle.service";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  createSupabaseContentLifecycleRepository,
  mapContentLifecycleRepositoryError,
} from "./lifecycle.repository.server";

const actorUserId = "7d3ec361-f0a0-4300-8808-c34ed4e86542";
const contentId = "73cc7721-cb1e-4f01-8f21-7a1f1c37e2ae";
const revisionId = "c3644738-7ea4-4a38-8e6e-46b5b6a44a4b";

function createClient(result: { data: unknown; error: unknown }) {
  const rpc = mock(async () => result);
  return { client: { rpc } as unknown as SupabaseClient, rpc };
}

describe("content lifecycle repository", () => {
  test("creates draft and audit in one RPC", async () => {
    const { client, rpc } = createClient({
      data: { content_id: contentId, version: 1, revision_id: revisionId },
      error: null,
    });
    const repository = createSupabaseContentLifecycleRepository(client);
    await repository.create({ actorUserId, values: { title: "Draft" } });
    expect(rpc).toHaveBeenCalledWith("create_content_revision_with_audit", {
      p_actor_user_id: actorUserId,
      p_values: { title: "Draft" },
    });
  });
  test("sends a validated authoring mutation through one RPC", async () => {
    const { client, rpc } = createClient({
      data: { content_id: contentId, version: 8, revision_id: revisionId },
      error: null,
    });
    const repository = createSupabaseContentLifecycleRepository(client);

    await expect(
      repository.mutate({
        actorUserId,
        contentId,
        expectedVersion: 7,
        operation: "save_content",
        values: { title: "已儲存草稿" },
      }),
    ).resolves.toEqual({ contentId, version: 8, revisionId });
    expect(rpc).toHaveBeenCalledWith("mutate_content_revision_with_audit", {
      p_actor_user_id: actorUserId,
      p_content_id: contentId,
      p_expected_version: 7,
      p_operation: "save_content",
      p_values: { title: "已儲存草稿" },
    });
  });

  test("removes a draft association through its scoped RPC with the reviewed version", async () => {
    const linkId = "e15b192d-1327-45e0-8072-c9e61700c9ff";
    const { client, rpc } = createClient({
      data: { content_id: contentId, revision_id: revisionId, version: 9, child_id: linkId },
      error: null,
    });
    const service = createContentLifecycleService(createSupabaseContentLifecycleRepository(client));
    expect(() => service.removeLink({ actorUserId, contentId, input: { linkId } })).toThrow();
    expect(() =>
      service.removeLink({ actorUserId, contentId, input: { linkId: "", expectedVersion: 8 } }),
    ).toThrow();
    expect(rpc).not.toHaveBeenCalled();
    await expect(
      service.removeLink({ actorUserId, contentId, input: { linkId, expectedVersion: 8 } }),
    ).resolves.toEqual({ contentId, revisionId, childId: linkId, version: 9 });
    expect(rpc).toHaveBeenCalledWith("remove_content_link_with_audit", {
      p_actor_user_id: actorUserId,
      p_content_id: contentId,
      p_expected_version: 8,
      p_link_id: linkId,
    });
  });

  test("publishes a selected revision with version and idempotency guards", async () => {
    const { client, rpc } = createClient({
      data: { content_id: contentId, version: 9, revision_id: revisionId },
      error: null,
    });
    const repository = createSupabaseContentLifecycleRepository(client);

    await repository.publish({
      actorUserId,
      contentId,
      revisionId,
      expectedVersion: 8,
      idempotencyKey: "content-publish-00000001",
    });

    expect(rpc).toHaveBeenCalledWith("publish_content_revision", {
      p_actor_user_id: actorUserId,
      p_content_id: contentId,
      p_revision_id: revisionId,
      p_expected_version: 8,
      p_idempotency_key: "content-publish-00000001",
    });
  });

  test("restores history as a new draft revision", async () => {
    const { client, rpc } = createClient({
      data: { content_id: contentId, version: 10, revision_id: revisionId },
      error: null,
    });
    const repository = createSupabaseContentLifecycleRepository(client);

    await repository.restore({ actorUserId, contentId, revisionId, expectedVersion: 9 });

    expect(rpc).toHaveBeenCalledWith("restore_content_revision", {
      p_actor_user_id: actorUserId,
      p_content_id: contentId,
      p_revision_id: revisionId,
      p_expected_version: 9,
    });
  });

  test("maps database concurrency, missing, and validation errors", () => {
    expect(mapContentLifecycleRepositoryError({ code: "40001" }).code).toBe("conflict");
    expect(mapContentLifecycleRepositoryError({ code: "P0002" }).code).toBe("not_found");
    expect(mapContentLifecycleRepositoryError({ code: "23514" }).code).toBe("invalid");
  });

  test("BUG-69: names the known database refusals with a safe reason code", () => {
    const linkKey = "content_link_content_item_id_linked_type_linked_id_relationship_key";
    const cases = [
      [
        { code: "23514", message: "Internal update media cannot be a cover" },
        { code: "invalid", status: 422, reason: "media_cover_internal" },
      ],
      [
        { code: "23514", message: "Media session expired" },
        { code: "invalid", status: 422, reason: "session_expired" },
      ],
      [
        { code: "23505", message: `duplicate key value violates unique constraint "${linkKey}"` },
        { code: "invalid", status: 422, reason: "link_exists" },
      ],
      [
        {
          code: "23505",
          message:
            'duplicate key value violates unique constraint "content_link_one_primary_animal_idx"',
        },
        { code: "invalid", status: 422, reason: "primary_subject_exists" },
      ],
      [
        {
          code: "23505",
          message: 'duplicate key value violates unique constraint "content_item_slug_key"',
        },
        { code: "conflict", status: 409, reason: "slug_taken" },
      ],
      [
        { code: "23505", message: "Published slug already used" },
        { code: "conflict", status: 409, reason: "slug_taken" },
      ],
    ] as const;
    for (const [databaseError, expected] of cases) {
      const error = mapContentLifecycleRepositoryError(databaseError);
      expect(error).toMatchObject(expected);
      // The reason is a code: the database's own text never reaches the response.
      expect(error.message).not.toContain(databaseError.message);
    }
  });

  test("BUG-69: a duplicate link from create_link is not a stale-version conflict", () => {
    const error = mapContentLifecycleRepositoryError({
      code: "23505",
      message:
        'duplicate key value violates unique constraint "content_link_content_item_id_linked_type_linked_id_relationship_key"',
    });
    expect(error.code).not.toBe("conflict");
    expect(error.status).not.toBe(409);
  });

  test("BUG-69: an unrecognised refusal keeps its category and carries no reason", () => {
    expect(mapContentLifecycleRepositoryError({ code: "23505", message: "other" })).toMatchObject({
      code: "conflict",
      reason: undefined,
    });
    expect(mapContentLifecycleRepositoryError({ code: "40001" }).reason).toBeUndefined();
    expect(mapContentLifecycleRepositoryError({ code: "23514" }).reason).toBeUndefined();
  });

  test("rejects malformed RPC results", async () => {
    const { client } = createClient({ data: { version: "8" }, error: null });
    const repository = createSupabaseContentLifecycleRepository(client);
    await expect(
      repository.restore({ actorUserId, contentId, revisionId, expectedVersion: 7 }),
    ).rejects.toMatchObject({ code: "internal", status: 500 });
  });
});

test("revision history is capped and paged before returning rows", async () => {
  const calls: string[] = [];
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    limit: (value: number) => {
      calls.push(`limit:${value}`);
      return query;
    },
    lt: (field: string, value: number) => {
      calls.push(`${field}<${value}`);
      return query;
    },
    then: (resolve: (data: unknown) => unknown) =>
      Promise.resolve(resolve({ data: [], error: null })),
  };
  const repository = createSupabaseContentLifecycleRepository({
    from: () => query,
  } as unknown as SupabaseClient);
  expect(await repository.listRevisions(contentId, 42)).toEqual([]);
  expect(calls).toEqual(["limit:20", "version<42"]);
});
