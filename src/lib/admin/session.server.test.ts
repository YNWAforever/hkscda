import { beforeEach, describe, expect, test } from "bun:test";

import type { AdminRole, AdminStatus } from "./access";

const activeAdmin = {
  id: "admin-row",
  auth_user_id: "auth-user",
  email: "admin@example.com",
  role: "admin" as AdminRole,
  status: "active" as AdminStatus,
};

function createAdminClient(admin = activeAdmin) {
  return {
    auth: {
      getUser: async (token: string) => ({
        data: { user: token === "valid-token" ? { id: "auth-user", email: admin.email } : null },
        error: token === "valid-token" ? null : new Error("Invalid authorization token"),
      }),
    },
    from: (table: string) => {
      if (table !== "admin_user") throw new Error(`unexpected table ${table}`);
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: admin, error: null }),
          }),
        }),
      };
    },
  };
}

const {
  ADMIN_IDENTITY_CACHE_TTL_MS,
  clearAdminIdentityCache,
  getAdminUserFromRequest,
  invalidateAdminIdentityCache,
  requireAdmin,
} = await import("./session.server");

function jwtWithExpiry(expiresAtMs: number) {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    sub: "auth-user",
    exp: Math.floor(expiresAtMs / 1000),
  })}.signature`;
}

test("optional auth/role observer sees both stages and cannot change authorization", async () => {
  const stages: string[] = [];
  let clock = 0;
  const result = await getAdminUserFromRequest(
    new Request("https://example.invalid", { headers: { authorization: "Bearer valid-token" } }),
    createAdminClient() as never,
    {
      now: () => clock++,
      observeTiming: (stage) => {
        stages.push(stage);
        throw new Error("observer failed");
      },
    },
  );
  expect(result.authUserId).toBe("auth-user");
  expect(stages).toEqual(["auth", "role"]);
});

describe("admin server session", () => {
  beforeEach(() => {
    clearAdminIdentityCache();
  });

  test("loads an active admin from a bearer token", async () => {
    await expect(
      getAdminUserFromRequest(
        new Request("https://example.test/api/admin/me", {
          headers: { authorization: "Bearer valid-token" },
        }),
        createAdminClient() as never,
      ),
    ).resolves.toEqual({
      id: "admin-row",
      authUserId: "auth-user",
      email: "admin@example.com",
      role: "admin",
      status: "active",
    });
  });

  test("reuses a verified identity for the short TTL, then resolves it again", async () => {
    let now = 1_000;
    let authCalls = 0;
    const client = createAdminClient();
    const originalGetUser = client.auth.getUser;
    client.auth.getUser = async (token: string) => {
      authCalls++;
      return originalGetUser(token);
    };
    const request = new Request("https://example.test/api/admin/me", {
      headers: { authorization: "Bearer valid-token" },
    });

    const stages: string[] = [];
    const first = await getAdminUserFromRequest(request, client as never, {
      cacheClock: () => now,
      observeTiming: (stage) => stages.push(stage),
    });
    const second = await getAdminUserFromRequest(request, client as never, {
      cacheClock: () => now,
      observeTiming: (stage) => stages.push(stage),
    });
    expect(second).toEqual(first);
    expect(authCalls).toBe(1);
    expect(stages).toEqual(["auth", "role", "cache"]);

    now += ADMIN_IDENTITY_CACHE_TTL_MS + 1;
    await getAdminUserFromRequest(request, client as never, { cacheClock: () => now });
    expect(authCalls).toBe(2);
  });

  test("concurrent page queries share one in-flight auth + role lookup", async () => {
    let authCalls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const client = createAdminClient();
    client.auth.getUser = async () => {
      authCalls++;
      await gate;
      return { data: { user: { id: "auth-user", email: "admin@example.com" } }, error: null };
    };
    const request = new Request("https://example.test/api/admin/me", {
      headers: { authorization: "Bearer valid-token" },
    });
    const first = getAdminUserFromRequest(request, client as never);
    const second = getAdminUserFromRequest(request, client as never);
    await Promise.resolve();
    release();
    const results = await Promise.all([first, second]);
    expect(results.map((admin) => admin.authUserId)).toEqual(["auth-user", "auth-user"]);
    expect(authCalls).toBe(1);
  });

  test("never serves a cached identity beyond the token's own expiry", async () => {
    const expiresAt = 1_007_000;
    let now = 1_000_000;
    let authCalls = 0;
    const token = jwtWithExpiry(expiresAt);
    const client = createAdminClient();
    client.auth.getUser = async () => {
      authCalls += 1;
      if (now >= expiresAt) {
        return { data: { user: null }, error: new Error("expired") };
      }
      return { data: { user: { id: "auth-user", email: activeAdmin.email } }, error: null };
    };
    const request = new Request("https://example.test/api/admin/me", {
      headers: { authorization: `Bearer ${token}` },
    });

    await getAdminUserFromRequest(request, client as never, { cacheClock: () => now });
    now = expiresAt - 1;
    await getAdminUserFromRequest(request, client as never, { cacheClock: () => now });
    expect(authCalls).toBe(1);

    now = expiresAt;
    await expect(
      getAdminUserFromRequest(request, client as never, { cacheClock: () => now }),
    ).rejects.toMatchObject({ status: 401 });
    expect(authCalls).toBe(2);
  });

  test("invalidation exposes a role change and a disabled account immediately", async () => {
    let authCalls = 0;
    const row = { ...activeAdmin };
    const client = createAdminClient(row);
    const originalGetUser = client.auth.getUser;
    client.auth.getUser = async (token: string) => {
      authCalls += 1;
      return originalGetUser(token);
    };
    const request = new Request("https://example.test/api/admin/me", {
      headers: { authorization: "Bearer valid-token" },
    });

    expect((await getAdminUserFromRequest(request, client as never)).role).toBe("admin");
    row.role = "staff";
    invalidateAdminIdentityCache("auth-user");
    expect((await getAdminUserFromRequest(request, client as never)).role).toBe("staff");
    expect(authCalls).toBe(2);

    row.status = "disabled";
    invalidateAdminIdentityCache("auth-user");
    await expect(getAdminUserFromRequest(request, client as never)).rejects.toMatchObject({
      status: 403,
    });
    expect(authCalls).toBe(3);
  });

  test("the TTL bounds revocation when another isolate changes the account", async () => {
    let now = 1_000;
    let authCalls = 0;
    const row = { ...activeAdmin };
    const client = createAdminClient(row);
    const originalGetUser = client.auth.getUser;
    client.auth.getUser = async (token: string) => {
      authCalls += 1;
      return originalGetUser(token);
    };
    const request = new Request("https://example.test/api/admin/me", {
      headers: { authorization: "Bearer valid-token" },
    });

    await getAdminUserFromRequest(request, client as never, { cacheClock: () => now });
    row.status = "disabled";
    now += ADMIN_IDENTITY_CACHE_TTL_MS + 1;
    await expect(
      getAdminUserFromRequest(request, client as never, { cacheClock: () => now }),
    ).rejects.toMatchObject({ status: 403 });
    expect(authCalls).toBe(2);
  });

  test("ordinary lookups never join or trigger a pending-invite activation", async () => {
    let authCalls = 0;
    let rpcCalls = 0;
    let releaseRpc!: () => void;
    const rpcGate = new Promise<void>((resolve) => {
      releaseRpc = resolve;
    });
    let rpcStarted!: () => void;
    const rpcStartedPromise = new Promise<void>((resolve) => {
      rpcStarted = resolve;
    });
    const pending = { ...activeAdmin, status: "pending" as AdminStatus };
    const client = {
      auth: {
        getUser: async () => {
          authCalls += 1;
          return {
            data: { user: { id: pending.auth_user_id, email: pending.email } },
            error: null,
          };
        },
      },
      from: () => ({
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: pending, error: null }) }),
        }),
      }),
      rpc: async () => {
        rpcCalls += 1;
        rpcStarted();
        await rpcGate;
        return { data: { ...pending, status: "active" }, error: null };
      },
    };
    const request = new Request("https://example.test/api/admin/me", {
      headers: { authorization: "Bearer valid-token" },
    });

    const activation = getAdminUserFromRequest(request, client as never, {
      activatePendingInvite: true,
    });
    await rpcStartedPromise;
    await expect(
      getAdminUserFromRequest(request, client as never, { activatePendingInvite: false }),
    ).rejects.toMatchObject({ status: 403 });
    expect(rpcCalls).toBe(1);
    releaseRpc();
    expect((await activation).status).toBe("active");
    // The verified activation may warm the normal cache so the first page fan-out is free.
    expect((await getAdminUserFromRequest(request, client as never)).status).toBe("active");
    expect(authCalls).toBe(2);
  });

  test("an invalidation during an in-flight lookup prevents stale cache repopulation", async () => {
    let authCalls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started!: () => void;
    const startedPromise = new Promise<void>((resolve) => {
      started = resolve;
    });
    const client = createAdminClient();
    client.auth.getUser = async () => {
      authCalls += 1;
      if (authCalls === 1) {
        started();
        await gate;
      }
      return { data: { user: { id: "auth-user", email: activeAdmin.email } }, error: null };
    };
    const request = new Request("https://example.test/api/admin/me", {
      headers: { authorization: "Bearer valid-token" },
    });

    const inFlight = getAdminUserFromRequest(request, client as never);
    await startedPromise;
    invalidateAdminIdentityCache("auth-user");
    release();
    await expect(inFlight).resolves.toMatchObject({ role: "admin" });
    await getAdminUserFromRequest(request, client as never);
    expect(authCalls).toBe(2);
  });

  test("invalid bearer tokens are never cached", async () => {
    let authCalls = 0;
    const client = createAdminClient();
    client.auth.getUser = async () => {
      authCalls += 1;
      return { data: { user: null }, error: new Error("Invalid token") };
    };
    const request = new Request("https://example.test/api/admin/me", {
      headers: { authorization: "Bearer not-valid" },
    });
    await expect(getAdminUserFromRequest(request, client as never)).rejects.toMatchObject({
      status: 401,
    });
    await expect(getAdminUserFromRequest(request, client as never)).rejects.toMatchObject({
      status: 401,
    });
    expect(authCalls).toBe(2);
  });

  test("returns a 401 response when the bearer token is missing", async () => {
    try {
      await getAdminUserFromRequest(
        new Request("https://example.test/api/admin/me"),
        createAdminClient() as never,
      );
      throw new Error("expected response");
    } catch (error) {
      expect(error).toBeInstanceOf(Response);
      expect((error as Response).status).toBe(401);
    }
  });

  test("activates a pending invite through one atomic RPC", async () => {
    const calls: unknown[] = [];
    const pending = { ...activeAdmin, status: "pending" as AdminStatus };
    const client = {
      auth: {
        getUser: async () => ({
          data: { user: { id: pending.auth_user_id, email: pending.email } },
          error: null,
        }),
      },
      from(table: string) {
        if (table !== "admin_user") throw new Error("unexpected direct table write: " + table);
        return {
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: pending, error: null }) }),
          }),
        };
      },
      async rpc(name: string, args: unknown) {
        calls.push({ name, args });
        return { data: { ...pending, status: "active" }, error: null };
      },
    };

    const result = await getAdminUserFromRequest(
      new Request("https://example.test/api/admin/me", {
        headers: { authorization: "Bearer valid-token" },
      }),
      client as never,
      { activatePendingInvite: true },
    );

    expect(result.status).toBe("active");
    expect(calls).toEqual([
      {
        name: "activate_admin_invite_with_audit",
        args: { p_auth_user_id: pending.auth_user_id },
      },
    ]);
  });
  test("returns a 403 response when the role is not allowed", async () => {
    try {
      await requireAdmin(
        new Request("https://example.test/api/admin/content", {
          headers: { authorization: "Bearer valid-token" },
        }),
        ["staff"],
        createAdminClient() as never,
      );
      throw new Error("expected response");
    } catch (error) {
      expect(error).toBeInstanceOf(Response);
      expect((error as Response).status).toBe(403);
    }
  });
});
