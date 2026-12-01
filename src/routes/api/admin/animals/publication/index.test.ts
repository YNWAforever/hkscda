import { afterAll, expect, mock, test } from "bun:test";

const realSupabaseServerModule = {
  ...(await import("../../../../../lib/donations/supabase.server")),
};
let activeClient: unknown;
mock.module("../../../../../lib/donations/supabase.server", () => ({
  ...realSupabaseServerModule,
  createSupabaseServiceClient: () => activeClient,
  requireAdmin: async () => ({ authUserId: "staff-user" }),
}));

const { Route } = await import("./index");

afterAll(() => {
  mock.module("../../../../../lib/donations/supabase.server", () => realSupabaseServerModule);
});

function queryRow(data: unknown) {
  const query = {
    eq: () => query,
    gt: () => query,
    maybeSingle: async () => ({ data, error: null }),
  };
  return { select: () => query };
}

test("draft saves require an explicit safe revision before the mutation RPC", async () => {
  const rpc = mock(async () => ({ data: { kind: "saved", revision: 2 }, error: null }));
  activeClient = { rpc };
  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  for (const revision of [undefined, null, "1", -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    const response = await handler({
      request: new Request("http://localhost/api/admin/animals/publication/", {
        method: "POST",
        body: JSON.stringify({
          kind: "save",
          animal_id: "11111111-1111-4111-8111-111111111111",
          expected_revision: revision,
          body: { name: "Synthetic draft" },
        }),
      }),
    } as never);
    if (!(response instanceof Response)) throw new Error("Expected HTTP response");
    expect(response.status).toBe(422);
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
  expect(rpc).not.toHaveBeenCalled();
});

test("unpublishing sends only the verified actor, animal and revision to the audited RPC", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const rpc = mock(async () => ({
    data: { kind: "visibility", revision: 7, publication_state: "unpublished" },
    error: null,
  }));
  activeClient = { rpc };
  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  const request = (revision: unknown) =>
    handler({
      request: new Request("http://localhost/api/admin/animals/publication/", {
        method: "POST",
        body: JSON.stringify({
          kind: "unpublish",
          animal_id: id,
          expected_revision: revision,
          actor: "spoof",
          body: { name: "Working copy" },
        }),
      }),
    } as never);
  const invalid = await request(null);
  expect((invalid as Response).status).toBe(422);
  expect(rpc).not.toHaveBeenCalled();
  const result = await request(6);
  expect((result as Response).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith("unpublish_animal_with_audit", {
    p_actor: "staff-user",
    p_animal_id: id,
    p_expected_revision: 6,
  });
  activeClient = { rpc: async () => ({ data: { kind: "conflict" }, error: null }) };
  expect(((await request(6)) as Response).status).toBe(409);
});

test("valid draft revisions retain saved and stale-write responses", async () => {
  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  for (const [revision, data, status] of [
    [0, { kind: "saved", revision: 1 }, 200],
    [1, { kind: "saved", revision: 2 }, 200],
  ] as const) {
    activeClient = { rpc: async () => ({ data, error: null }) };
    const response = await handler({
      request: new Request("http://localhost/api/admin/animals/publication/", {
        method: "POST",
        body: JSON.stringify({ kind: "save", expected_revision: revision }),
      }),
    } as never);
    if (!(response instanceof Response)) throw new Error("Expected HTTP response");
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(data);
  }
});

test("CMS-01: a stale draft save answers 409 with the actionable stale_draft code", async () => {
  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  activeClient = { rpc: async () => ({ data: { kind: "conflict" }, error: null }) };

  const response = await handler({
    request: new Request("http://localhost/api/admin/animals/publication/", {
      method: "POST",
      body: JSON.stringify({ kind: "save", expected_revision: 1 }),
    }),
  } as never);

  if (!(response instanceof Response)) throw new Error("Expected HTTP response");
  expect(response.status).toBe(409);
  expect(response.headers.get("cache-control")).toBe("no-store");
  // Previously the raw `{kind:"conflict"}` reached the editor, which had no way to tell a
  // stale revision from a failed save, so every retry re-sent the same revision.
  const body = (await response.json()) as { error: { code: string; message: string } };
  expect(body.error.code).toBe("stale_draft");
  expect(body.error.message.length).toBeGreaterThan(0);
});

test("CMS-06: an authoring read returns the current revision's saved review", async () => {
  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");

  for (const [classification, evidence] of [
    ["approved", "獸醫報告"],
    ["needs_review", "待補來源"],
  ] as const) {
    activeClient = {
      rpc: async () => ({
        data: { kind: "read", draft: { revision: 3 }, versions: [] },
        error: null,
      }),
      from: (table: string) =>
        queryRow(
          table === "animals"
            ? { id: "animal-1", name: "Synthetic" }
            : table === "editorial_content_review"
              ? { classification, evidence }
              : null,
        ),
    };

    const response = await handler({
      request: new Request("http://localhost/api/admin/animals/publication/", {
        method: "POST",
        body: JSON.stringify({
          kind: "read",
          animal_id: "11111111-1111-4111-8111-111111111111",
        }),
      }),
    } as never);

    if (!(response instanceof Response)) throw new Error("Expected HTTP response");
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      review: { classification: string; evidence: string } | null;
      animal: { id: string } | null;
    };
    expect(body.review).toEqual({ classification, evidence });
    expect(body.animal?.id).toBe("animal-1");
  }
});

test("CMS-06: a read with no review for the revision returns review null", async () => {
  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  activeClient = {
    rpc: async () => ({
      data: { kind: "read", draft: { revision: 4 }, versions: [] },
      error: null,
    }),
    from: (table: string) =>
      queryRow(table === "editorial_content_review" ? null : { id: "animal-1" }),
  };

  const response = await handler({
    request: new Request("http://localhost/api/admin/animals/publication/", {
      method: "POST",
      body: JSON.stringify({ kind: "read", animal_id: "11111111-1111-4111-8111-111111111111" }),
    }),
  } as never);

  if (!(response instanceof Response)) throw new Error("Expected HTTP response");
  expect(response.status).toBe(200);
  expect((await response.json()).review).toBeNull();
});

test("BUG-22: version restores require an explicit revision and answer a stale one with 409", async () => {
  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  const restore = (revision: unknown) =>
    handler({
      request: new Request("http://localhost/api/admin/animals/publication/", {
        method: "POST",
        body: JSON.stringify({
          kind: "copy",
          animal_id: "11111111-1111-4111-8111-111111111111",
          version_id: "22222222-2222-4222-8222-222222222222",
          expected_revision: revision,
        }),
      }),
    } as never);

  const rpc = mock(async () => ({ data: { kind: "copied", revision: 3 }, error: null }));
  activeClient = { rpc };
  for (const revision of [undefined, null, "2", -1, 1.5]) {
    const response = await restore(revision);
    if (!(response instanceof Response)) throw new Error("Expected HTTP response");
    expect(response.status).toBe(422);
  }
  expect(rpc).not.toHaveBeenCalled();

  for (const [data, status] of [
    [{ kind: "copied", revision: 3 }, 200],
    [{ kind: "conflict" }, 409],
  ] as const) {
    activeClient = { rpc: async () => ({ data, error: null }) };
    const response = await restore(2);
    if (!(response instanceof Response)) throw new Error("Expected HTTP response");
    expect(response.status).toBe(status);
  }
});

test("does not expose a preview owned by another staff member before the publish RPC rejects it", async () => {
  const download = mock(async () => ({ data: new Blob(["private image"]), error: null }));
  const upload = mock(async () => ({ error: null }));
  activeClient = {
    from: (table: string) => {
      expect(table).toBe("animal_publication_preview");
      const filters = new Map<string, unknown>();
      const query = {
        eq(column: string, value: unknown) {
          filters.set(column, value);
          return query;
        },
        gt() {
          return query;
        },
        async maybeSingle() {
          return {
            data:
              filters.get("created_by") === "staff-user"
                ? null
                : { body: { draft_image_path: "animal-1/private-draft.jpg" } },
            error: null,
          };
        },
      };
      return { select: () => query };
    },
    storage: {
      from: (bucket: string) =>
        bucket === "animal-draft-images"
          ? { download }
          : {
              upload,
              getPublicUrl: () => ({ data: { publicUrl: "https://example.test/leaked.jpg" } }),
            },
    },
    rpc: async () => ({ data: { kind: "conflict" }, error: null }),
  };

  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  const response = await handler({
    request: new Request("http://localhost/api/admin/animals/publication/", {
      method: "POST",
      body: JSON.stringify({ kind: "publish", preview_id: "preview-1", animal_id: "animal-1" }),
    }),
  } as never);

  if (!(response instanceof Response)) throw new Error("Expected HTTP response");
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    error: { code: "stale_preview", message: "草稿已變更，請重新預覽。" },
  });
  expect(download).not.toHaveBeenCalled();
  expect(upload).not.toHaveBeenCalled();
});

test("does not promote images from a preview of an older draft revision", async () => {
  const download = mock(async () => ({ data: new Blob(["old image"]), error: null }));
  const upload = mock(async () => ({ error: null }));
  activeClient = {
    from: (table: string) => {
      if (table === "animal_publication_preview")
        return queryRow({ body: { draft_image_path: "animal-1/old.jpg" }, draft_revision: 1 });
      if (table === "animal_draft") return queryRow({ revision: 2 });
      throw new Error("Unexpected table: " + table);
    },
    storage: {
      from: (bucket: string) =>
        bucket === "animal-draft-images"
          ? { download }
          : {
              upload,
              getPublicUrl: () => ({ data: { publicUrl: "https://example.test/old.jpg" } }),
            },
    },
    rpc: async () => ({ data: { kind: "conflict" }, error: null }),
  };

  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  const response = await handler({
    request: new Request("http://localhost/api/admin/animals/publication/", {
      method: "POST",
      body: JSON.stringify({ kind: "publish", preview_id: "preview-1", animal_id: "animal-1" }),
    }),
  } as never);

  if (!(response instanceof Response)) throw new Error("Expected HTTP response");
  expect(response.status).toBe(409);
  expect(download).not.toHaveBeenCalled();
  expect(upload).not.toHaveBeenCalled();
});

test("does not promote an unreviewed animal image before editorial approval rejects publish", async () => {
  const download = mock(async () => ({ data: new Blob(["unreviewed image"]), error: null }));
  const upload = mock(async () => ({ error: null }));
  const rpc = mock(async () => ({ data: null, error: { code: "22023" } }));
  activeClient = {
    from: (table: string) => {
      if (table === "animal_publication_preview")
        return queryRow({
          body: { publication_state: "published", draft_image_path: "animal-1/unreviewed.jpg" },
          draft_revision: 1,
        });
      if (table === "animal_draft") return queryRow({ revision: 1 });
      if (table === "editorial_content_review") return queryRow(null);
      throw new Error("Unexpected table: " + table);
    },
    storage: {
      from: (bucket: string) =>
        bucket === "animal-draft-images"
          ? { download }
          : {
              upload,
              getPublicUrl: () => ({ data: { publicUrl: "https://example.test/unreviewed.jpg" } }),
            },
    },
    rpc,
  };

  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  const response = await handler({
    request: new Request("http://localhost/api/admin/animals/publication/", {
      method: "POST",
      body: JSON.stringify({ kind: "publish", preview_id: "preview-1", animal_id: "animal-1" }),
    }),
  } as never);

  if (!(response instanceof Response)) throw new Error("Expected HTTP response");
  expect(response.status).toBe(422);
  // A missing review answered invalid_draft before BUG-54, which the editor showed
  // as "preview again"; it now has its own code pointing to source review.
  expect(await response.json()).toEqual({
    error: {
      code: "review_required",
      message: "此已儲存版本尚未通過來源審核，請先完成來源審核再發布。",
    },
  });
  expect(download).not.toHaveBeenCalled();
  expect(upload).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});

test("a failed publish never copies private media into the public bucket", async () => {
  const remove = mock(async (_paths: string[]) => ({ error: null }));
  const upload = mock(async (_path: string) => ({
    error: { message: "The resource already exists" },
  }));
  activeClient = {
    from: (table: string) => {
      if (table === "animal_publication_preview")
        return queryRow({
          body: { publication_state: "published", draft_image_path: "draft-cover.jpg" },
          draft_revision: 1,
        });
      if (table === "animal_draft") return queryRow({ revision: 1 });
      if (table === "editorial_content_review") return queryRow({ classification: "approved" });
      throw new Error("Unexpected table: " + table);
    },
    storage: {
      from: (bucket: string) =>
        bucket === "animal-draft-images"
          ? { download: async () => ({ data: new Blob(["image"]), error: null }) }
          : {
              upload,
              remove,
              getPublicUrl: () => ({ data: { publicUrl: "https://example.test/existing.jpg" } }),
            },
    },
    rpc: async () => ({ data: null, error: { code: "22023" } }),
  };

  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  const response = await handler({
    request: new Request("http://localhost/api/admin/animals/publication/", {
      method: "POST",
      body: JSON.stringify({ kind: "publish", preview_id: "preview-1", animal_id: "animal-1" }),
    }),
  } as never);

  if (!(response instanceof Response)) throw new Error("Expected HTTP response");
  expect(response.status).toBe(422);
  expect(upload).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
});

test("publish ignores caller-supplied media that was not in the preview", async () => {
  const rpc = mock(async (_name: string, args: { p_command: Record<string, unknown> }) => ({
    data: { kind: "published" },
    error: null,
  }));
  activeClient = {
    from: (table: string) => {
      if (table === "animal_publication_preview")
        return queryRow({
          body: { publication_state: "published", image_url: "https://example.test/reviewed.jpg" },
          draft_revision: 1,
        });
      if (table === "animal_draft") return queryRow({ revision: 1 });
      if (table === "editorial_content_review") return queryRow({ classification: "approved" });
      throw new Error("Unexpected table: " + table);
    },
    storage: {
      from: () => {
        throw new Error("No upload was reviewed");
      },
    },
    rpc,
  };

  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  const response = await handler({
    request: new Request("http://localhost/api/admin/animals/publication/", {
      method: "POST",
      body: JSON.stringify({
        kind: "publish",
        preview_id: "preview-1",
        animal_id: "animal-1",
        published_image_url: "https://evil.test/unreviewed.jpg",
        publication_gallery: [{ url: "https://evil.test/unreviewed.jpg" }],
        published_gallery: [{ url: "https://evil.test/unreviewed.jpg" }],
      }),
    }),
  } as never);

  if (!(response instanceof Response)) throw new Error("Expected HTTP response");
  expect(response.status).toBe(200);
  const command = rpc.mock.calls[0]?.[1].p_command;
  expect(command).not.toHaveProperty("published_image_url");
  expect(command).not.toHaveProperty("publication_gallery");
  expect(command).not.toHaveProperty("published_gallery");
});
test("publication rejects null and oversized JSON before calling the RPC", async () => {
  const rpc = mock(async () => ({ data: null, error: null }));
  activeClient = { rpc };
  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");

  for (const [body, expectedStatus] of [
    ["null", 400],
    [JSON.stringify({ padding: "x".repeat(9 * 1024 * 1024) }), 413],
  ] as const) {
    const response = await handler({
      request: new Request("http://localhost/api/admin/animals/publication/", {
        method: "POST",
        body,
      }),
    } as never);
    if (!(response instanceof Response)) throw new Error("Expected HTTP response");
    expect(response.status).toBe(expectedStatus);
  }
  expect(rpc).not.toHaveBeenCalled();
});

test("promotes distinct gallery images only after the publish transaction commits", async () => {
  let published = false;
  const upload = mock(async (_path: string) => {
    expect(published).toBe(true);
    return { error: null };
  });
  const rpc = mock(async (name: string, _args: { p_command: Record<string, unknown> }) => {
    if (name === "publish_animal_publication_once") {
      published = true;
      return { data: { kind: "published" }, error: null };
    }
    return { data: true, error: null };
  });
  activeClient = {
    from: (table: string) => {
      if (table === "animal_publication_preview")
        return queryRow({
          body: {
            publication_state: "published",
            gallery: [
              {
                id: "duplicate",
                draft_path: "animal-1/first.jpg",
                review_status: "approved",
                sort_order: 0,
              },
              {
                id: "duplicate",
                draft_path: "animal-1/second.jpg",
                review_status: "approved",
                sort_order: 1,
              },
            ],
          },
          draft_revision: 1,
        });
      if (table === "animal_draft") return queryRow({ revision: 1 });
      if (table === "editorial_content_review") return queryRow({ classification: "approved" });
      throw new Error("Unexpected table: " + table);
    },
    storage: {
      from: (bucket: string) =>
        bucket === "animal-draft-images"
          ? { download: async () => ({ data: new Blob(["image"]), error: null }) }
          : {
              upload,
              getPublicUrl: (path: string) => ({
                data: { publicUrl: "https://example.test/" + path },
              }),
            },
    },
    rpc,
  };
  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  const response = await handler({
    request: new Request("http://localhost/api/admin/animals/publication/", {
      method: "POST",
      body: JSON.stringify({ kind: "publish", preview_id: "preview-1", animal_id: "animal-1" }),
    }),
  } as never);
  if (!(response instanceof Response)) throw new Error("Expected HTTP response");
  expect(response.status).toBe(200);
  const paths = upload.mock.calls.map(([path]) => path);
  expect(paths).toHaveLength(2);
  expect(paths).toEqual([
    "animal-1/versions/preview-1-gallery-0.jpg",
    "animal-1/versions/preview-1-gallery-1.jpg",
  ]);
  const publicationCommand = rpc.mock.calls[0]?.[1].p_command;
  expect(
    (publicationCommand?.publication_gallery as Array<{ draft_path: string }>)[0].draft_path,
  ).toBe("animal-1/first.jpg");
  expect(
    (publicationCommand?.published_gallery as Array<{ draft_path: string | null }>)[0].draft_path,
  ).toBeNull();
});

test("a committed publish reports pending media when Storage cannot copy immediately", async () => {
  const upload = mock(async () => ({ error: new Error("storage unavailable") }));
  const rpc = mock(async (name: string) =>
    name === "publish_animal_publication_once"
      ? { data: { kind: "published" }, error: null }
      : { data: true, error: null },
  );
  activeClient = {
    from: (table: string) => {
      if (table === "animal_publication_preview")
        return queryRow({
          body: {
            publication_state: "published",
            draft_image_path: "animal-1/private.jpg",
          },
          draft_revision: 1,
        });
      if (table === "animal_draft") return queryRow({ revision: 1 });
      if (table === "editorial_content_review") return queryRow({ classification: "approved" });
      throw new Error("Unexpected table: " + table);
    },
    storage: {
      from: (bucket: string) =>
        bucket === "animal-draft-images"
          ? { download: async () => ({ data: new Blob(["image"]), error: null }) }
          : {
              upload,
              getPublicUrl: (path: string) => ({
                data: {
                  publicUrl: "https://example.test/storage/v1/object/public/animal-images/" + path,
                },
              }),
            },
    },
    rpc,
  };
  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  const previousError = console.error;
  console.error = () => {};
  try {
    const response = await handler({
      request: new Request("http://localhost/api/admin/animals/publication/", {
        method: "POST",
        body: JSON.stringify({ kind: "publish", preview_id: "preview-1", animal_id: "animal-1" }),
      }),
    } as never);
    if (!(response instanceof Response)) throw new Error("Expected HTTP response");
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ kind: "published", media_pending: true });
    expect(upload).toHaveBeenCalledTimes(1);
  } finally {
    console.error = previousError;
  }
});

test("retrying a committed preview resumes its pending media copy", async () => {
  const sourcePath = "animal-1/private.jpg";
  const publicPath = "animal-1/versions/preview-1.jpg";
  const upload = mock(async () => ({ error: null }));
  const rpc = mock(async (name: string) =>
    name === "publish_animal_publication_once"
      ? { data: { kind: "published", version_id: "version-1", replayed: true }, error: null }
      : { data: true, error: null },
  );
  activeClient = {
    from: (table: string) => {
      if (table === "animal_publication_preview") return queryRow(null);
      if (table === "animal_publication_media_copy") {
        const query = {
          eq: () => query,
          is: () => query,
          limit: async () => ({
            data: [{ source_path: sourcePath, public_path: publicPath }],
            error: null,
          }),
        };
        return { select: () => query };
      }
      throw new Error("Unexpected table: " + table);
    },
    storage: {
      from: (bucket: string) =>
        bucket === "animal-draft-images"
          ? { download: async () => ({ data: new Blob(["image"]), error: null }) }
          : { upload },
    },
    rpc,
  };
  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  const response = await handler({
    request: new Request("http://localhost/api/admin/animals/publication/", {
      method: "POST",
      body: JSON.stringify({ kind: "publish", preview_id: "preview-1", animal_id: "animal-1" }),
    }),
  } as never);
  if (!(response instanceof Response)) throw new Error("Expected HTTP response");
  expect(response.status).toBe(200);
  expect(upload).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith("publish_animal_publication_once", {
    p_actor: "staff-user",
    p_command: expect.objectContaining({ preview_id: "preview-1" }),
  });
});

async function publishWith(client: unknown): Promise<Response> {
  activeClient = client;
  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  const response = await handler({
    request: new Request("http://localhost/api/admin/animals/publication/", {
      method: "POST",
      body: JSON.stringify({ kind: "publish", preview_id: "preview-1", animal_id: "animal-1" }),
    }),
  } as never);
  if (!(response instanceof Response)) throw new Error("Expected HTTP response");
  return response;
}

test("BUG-54: a draft revision with no approved review answers review_required, not a stale draft", async () => {
  const rpc = mock(async () => ({ data: null, error: null }));
  const response = await publishWith({
    from: (table: string) => {
      if (table === "animal_publication_preview")
        return queryRow({ body: { publication_state: "published" }, draft_revision: 3 });
      if (table === "animal_draft") return queryRow({ revision: 3 });
      if (table === "editorial_content_review") return queryRow({ classification: "needs_review" });
      throw new Error("Unexpected table: " + table);
    },
    rpc,
  });
  expect(response.status).toBe(422);
  const body = (await response.json()) as { error: { code: string; message: string } };
  expect(body.error.code).toBe("review_required");
  expect(body.error.message).toContain("來源審核");
  expect(rpc).not.toHaveBeenCalled();
});

test("BUG-54: the editorial-review trigger refusing the publish RPC answers review_required", async () => {
  const response = await publishWith({
    from: (table: string) => {
      if (table === "animal_publication_preview") return queryRow(null);
      throw new Error("Unexpected table: " + table);
    },
    rpc: async () => ({
      data: null,
      error: { code: "22023", message: "此版本尚未核實為可發布內容，請先完成內容來源審核" },
    }),
  });
  expect(response.status).toBe(422);
  const body = (await response.json()) as { error: { code: string } };
  expect(body.error.code).toBe("review_required");
});

test("BUG-54: any other 22023 from the publish RPC stays invalid_draft, and a stale preview stays 409", async () => {
  const invalid = await publishWith({
    from: () => queryRow(null),
    rpc: async () => ({ data: null, error: { code: "22023", message: "invalid animal draft" } }),
  });
  expect(invalid.status).toBe(422);
  expect(((await invalid.json()) as { error: { code: string } }).error.code).toBe("invalid_draft");
  const stale = await publishWith({
    from: () => queryRow(null),
    rpc: async () => ({ data: { kind: "conflict" }, error: null }),
  });
  expect(stale.status).toBe(409);
  expect(((await stale.json()) as { error: { code: string } }).error.code).toBe("stale_preview");
});

test("publishing in one step records the source confirmation inside the publish transaction", async () => {
  const updates: unknown[] = [];
  const rpcCalls: Array<{ name: string; args: unknown }> = [];
  activeClient = {
    from: (table: string) => {
      if (table !== "animal_publication_preview") throw new Error("Unexpected table: " + table);
      const query = {
        eq: () => query,
        gt: () => query,
        async maybeSingle() {
          return { data: null, error: null };
        },
      };
      return {
        select: () => query,
        update: (values: unknown) => {
          updates.push(values);
          return { eq: async () => ({ error: null }) };
        },
      };
    },
    rpc: async (name: string, args: unknown) => {
      rpcCalls.push({ name, args });
      if (name === "animal_publication_command") {
        return {
          data: {
            kind: "preview",
            preview_id: "preview-1",
            revision: 4,
            body: { publication_state: "unpublished", gallery: [] },
          },
          error: null,
        };
      }
      if (name === "publish_animal_publication_once") {
        return { data: { kind: "published", version_id: "version-1" }, error: null };
      }
      throw new Error("Unexpected rpc: " + name);
    },
  };

  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  const response = await handler({
    request: new Request("http://localhost/api/admin/animals/publication/", {
      method: "POST",
      body: JSON.stringify({
        kind: "publish_with_review",
        animal_id: "animal-1",
        expected_revision: 4,
        source: "staff_on_site",
        note: "",
      }),
    }),
  } as never);

  if (!(response instanceof Response)) throw new Error("Expected HTTP response");
  expect(response.status).toBe(200);
  // The source confirmation is no longer a separate RPC: the publish transaction records it
  // under the draft lock so it cannot be interleaved with another staff member's review.
  expect(rpcCalls.map((call) => call.name)).toEqual([
    "animal_publication_command",
    "publish_animal_publication_once",
  ]);
  expect(rpcCalls[1]?.args).toEqual({
    p_actor: "staff-user",
    p_command: {
      kind: "publish",
      animal_id: "animal-1",
      preview_id: "preview-1",
      expected_revision: 4,
      source: "staff_on_site",
      note: "",
    },
  });
  // Pressing 發布 publishes: the draft's own publication state is not asked of staff.
  expect(updates).toEqual([{ body: { publication_state: "published", gallery: [] } }]);
});

test("an explicit demo finding blocks the ordinary publish and cannot be overwritten", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const rpcCalls: string[] = [];
  activeClient = {
    from: (table: string) => {
      if (table === "animal_publication_preview")
        return queryRow({
          body: { publication_state: "published", gallery: [] },
          draft_revision: 5,
        });
      if (table === "animal_draft") return queryRow({ revision: 5 });
      throw new Error("Unexpected table: " + table);
    },
    rpc: async (name: string) => {
      rpcCalls.push(name);
      if (name === "animal_publication_command")
        return {
          data: {
            kind: "preview",
            preview_id: "preview-5",
            revision: 5,
            body: { publication_state: "published", gallery: [] },
          },
          error: null,
        };
      if (name === "publish_animal_publication_once")
        return {
          data: {
            kind: "unpublishable",
            revision: "5",
            classification: "demo",
            evidence: "示範資料 · 未核實",
          },
          error: null,
        };
      throw new Error("Unexpected rpc: " + name);
    },
  };

  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  const response = await handler({
    request: new Request("http://localhost/api/admin/animals/publication/", {
      method: "POST",
      body: JSON.stringify({
        kind: "publish_with_review",
        animal_id: id,
        expected_revision: 5,
        source: "staff_on_site",
        note: "",
      }),
    }),
  } as never);

  if (!(response instanceof Response)) throw new Error("Expected HTTP response");
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    error: {
      code: "review_unpublishable",
      message: expect.any(String),
      classification: "demo",
      evidence: "示範資料 · 未核實",
    },
  });
  // The review is re-checked inside the publish transaction; nothing was published.
  expect(rpcCalls).toEqual(["animal_publication_command", "publish_animal_publication_once"]);
});

test("a repeated publish of the live revision answers replayed with the existing version", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  activeClient = {
    from: (table: string) => {
      if (table === "animal_publication_preview") return queryRow(null);
      if (table === "animal_publication_media_copy") {
        const query = {
          eq: () => query,
          is: () => query,
          limit: async () => ({ data: [], error: null }),
        };
        return { select: () => query };
      }
      throw new Error("Unexpected table: " + table);
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, args });
      if (name === "animal_publication_command")
        return {
          data: {
            kind: "preview",
            preview_id: "preview-2",
            revision: 4,
            body: { publication_state: "published", gallery: [] },
          },
          error: null,
        };
      if (name === "publish_animal_publication_once")
        return {
          data: { kind: "published", version_id: "version-1", replayed: true },
          error: null,
        };
      throw new Error("Unexpected rpc: " + name);
    },
  };

  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  const response = await handler({
    request: new Request("http://localhost/api/admin/animals/publication/", {
      method: "POST",
      body: JSON.stringify({
        kind: "publish_with_review",
        animal_id: id,
        expected_revision: 4,
        source: "staff_on_site",
        note: "",
      }),
    }),
  } as never);

  if (!(response instanceof Response)) throw new Error("Expected HTTP response");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    kind: "published",
    version_id: "version-1",
    replayed: true,
  });
  const publish = rpcCalls.find((call) => call.name === "publish_animal_publication_once");
  expect(publish?.args).toEqual({
    p_actor: "staff-user",
    p_command: {
      kind: "publish",
      animal_id: id,
      preview_id: "preview-2",
      expected_revision: 4,
      source: "staff_on_site",
      note: "",
    },
  });
});

test("the authoring read signs saved private draft photos of this animal only", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const foreign = "22222222-2222-4222-8222-222222222222";
  const version = "33333333-3333-4333-8333-333333333333";
  const main = `${id}/${version}/main.jpg`;
  const gallery = `${id}/${version}/gallery-1.jpg`;
  const signed: Array<{ bucket: string; path: string; expiresIn: number }> = [];
  activeClient = {
    rpc: async () => ({
      data: {
        kind: "read",
        draft: {
          revision: 3,
          body: {
            draft_image_path: main,
            gallery: [
              { draft_path: gallery },
              { draft_path: `${foreign}/${version}/not-mine.jpg` },
              { draft_path: `${id}/legacy.jpg` },
              { url: "https://example.test/public.jpg" },
            ],
          },
        },
        versions: [],
      },
      error: null,
    }),
    from: (table: string) =>
      queryRow(
        table === "animals"
          ? { id }
          : table === "editorial_content_review"
            ? { classification: "approved", evidence: "核准" }
            : null,
      ),
    storage: {
      from: (bucket: string) => ({
        createSignedUrl: async (path: string, expiresIn: number) => {
          signed.push({ bucket, path, expiresIn });
          return { data: { signedUrl: `https://signed.test/${path}` }, error: null };
        },
      }),
    },
  };

  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (!handler) throw new Error("Animal publication POST handler missing");
  const response = await handler({
    request: new Request("http://localhost/api/admin/animals/publication/", {
      method: "POST",
      body: JSON.stringify({ kind: "read", animal_id: id }),
    }),
  } as never);

  if (!(response instanceof Response)) throw new Error("Expected HTTP response");
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    draft_photo_urls: Record<string, string>;
    review: unknown;
  };
  expect(body.draft_photo_urls).toEqual({
    [main]: `https://signed.test/${main}`,
    [gallery]: `https://signed.test/${gallery}`,
  });
  expect(signed).toEqual([
    { bucket: "animal-draft-images", path: main, expiresIn: 600 },
    { bucket: "animal-draft-images", path: gallery, expiresIn: 600 },
  ]);
  expect(body.review).toEqual({ classification: "approved", evidence: "核准" });
});

test("the authoring read stays available and editable when a thumbnail cannot be signed", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const version = "33333333-3333-4333-8333-333333333333";
  const gone = `${id}/${version}/gone.jpg`;
  const present = `${id}/${version}/present.jpg`;
  const previousError = console.error;
  console.error = () => {};
  try {
    activeClient = {
      rpc: async () => ({
        data: {
          kind: "read",
          draft: {
            revision: 2,
            body: {
              draft_image_path: gone,
              gallery: [{ draft_path: present }],
            },
          },
          versions: [],
        },
        error: null,
      }),
      from: (table: string) => queryRow(table === "animals" ? { id } : null),
      storage: {
        from: () => ({
          createSignedUrl: async (path: string) =>
            path.endsWith("gone.jpg")
              ? { data: { signedUrl: null }, error: new Error("storage unavailable") }
              : { data: { signedUrl: "https://signed.test/" + path }, error: null },
        }),
      },
    };

    const handlers = Route.options.server?.handlers;
    const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
    if (!handler) throw new Error("Animal publication POST handler missing");
    const response = await handler({
      request: new Request("http://localhost/api/admin/animals/publication/", {
        method: "POST",
        body: JSON.stringify({ kind: "read", animal_id: id }),
      }),
    } as never);

    if (!(response instanceof Response)) throw new Error("Expected HTTP response");
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      draft_photo_urls: Record<string, string>;
      draft: { body: { draft_image_path: string } };
    };
    // The failed path is absent; the rest of the draft is still returned for editing.
    expect(body.draft_photo_urls).toEqual({
      [present]: `https://signed.test/${present}`,
    });
    expect(body.draft.body.draft_image_path).toBe(gone);
  } finally {
    console.error = previousError;
  }
});
