/**
 * A fake Supabase for the admin E2E suite. It answers the requests the admin shell
 * needs to sign in and render: password and refresh-token grants, `auth/v1/user`,
 * logout, and the `admin_user` role lookup. Every other PostgREST read returns an
 * empty list and every RPC returns `[]`, unless a test overrides a path with
 * `respond()`. Nothing here talks to a real project.
 */

import type { AdminRole } from "../../../src/lib/admin/access";

export const E2E_PASSWORD = "Correct-Horse-Battery-1";

type Account = {
  id: string;
  email: string;
  role: AdminRole | null;
  status: string;
  createdAt?: string;
  inviteAcceptedAt?: string | null;
};

type OnboardingStateRow = {
  auth_user_id: string;
  role: AdminRole;
  completed_steps: string[];
  dismissed_at: string | null;
  updated_at: string;
};

const ONBOARDING_STEPS: Record<AdminRole, readonly string[]> = {
  admin: [
    "quick_nav",
    "setup_health",
    "payment_methods",
    "access_roles",
    "adoption_queue",
    "payment_exceptions",
    "content_review",
  ],
  staff: ["quick_nav", "adoption_queue", "followup_tasks", "volunteer_overview", "content_review"],
  treasurer: [
    "quick_nav",
    "setup_health",
    "payment_methods",
    "payment_exceptions",
    "sponsorship_proofs",
    "supporter_records",
  ],
};

export const ACCOUNTS: Record<string, Account> = {
  admin: {
    id: "00000000-0000-4000-8000-0000000000a1",
    email: "admin@e2e.test",
    role: "admin",
    status: "active",
  },
  staff: {
    id: "00000000-0000-4000-8000-0000000000a2",
    email: "staff@e2e.test",
    role: "staff",
    status: "active",
  },
  treasurer: {
    id: "00000000-0000-4000-8000-0000000000a3",
    email: "treasurer@e2e.test",
    role: "treasurer",
    status: "active",
  },
  // Has a Supabase Auth account but no admin_user row: an ordinary signed-in user.
  member: {
    id: "00000000-0000-4000-8000-0000000000a4",
    email: "member@e2e.test",
    role: null,
    status: "",
  },
};

/** RPCs whose real return value is an object rather than a row list. */
const RPC_FIXTURES: Record<string, unknown> = {
  editorial_review_queue: { items: [], total: 0 },
  editorial_quality_queue: { items: [], total: 0 },
  get_media_repair_backlog: { pending: 0, claimed: 0, failed: 0, oldestAgeSeconds: 0, items: [] },
  admin_waiting_on_me: { role: "staff", count: 0, items: [] },
  admin_my_activity: { items: [], completedToday: [] },
  admin_personal_assigned_followups: {
    activeCount: 0,
    activeItems: [],
    deferredCount: 0,
    deferredItems: [],
    returnedCount: 0,
    returnedItems: [],
  },
};

type Override = (request: Request) => Response | Promise<Response>;

const base64url = (value: string) => Buffer.from(value).toString("base64url");

/** Unsigned JWT-shaped token; the fake decides validity by lookup, not signature. */
function tokenFor(account: Account, issued: number, expiresIn: number) {
  const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64url(
    JSON.stringify({
      sub: account.id,
      email: account.email,
      role: "authenticated",
      aud: "authenticated",
      iat: Math.floor(issued / 1000),
      exp: Math.floor(issued / 1000) + expiresIn,
      session_id: crypto.randomUUID(),
    }),
  );
  return `${header}.${payload}.e2e-signature0`;
}

export function startFakeSupabase(port: number) {
  const tokens = new Map<string, Account>();
  const refreshTokens = new Map<string, Account>();
  const overrides = new Map<string, Override>();
  const failedLogins = new Map<string, number>();
  const requests: string[] = [];
  const onboardingStates = new Map<string, OnboardingStateRow>();

  function filterValues(filter: string | null): string[] | null {
    if (!filter) return null;
    if (filter.startsWith("eq.")) return [filter.slice(3).replace(/^"|"$/g, "")];
    if (filter.startsWith("in.(") && filter.endsWith(")")) {
      return filter
        .slice(4, -1)
        .split(",")
        .map((value) => value.trim().replace(/^"|"$/g, ""));
    }
    return null;
  }

  function userJson(account: Account) {
    return {
      id: account.id,
      aud: "authenticated",
      role: "authenticated",
      email: account.email,
      email_confirmed_at: "2026-01-01T00:00:00Z",
      app_metadata: { provider: "email" },
      user_metadata: {},
      created_at: "2026-01-01T00:00:00Z",
    };
  }

  function session(account: Account, expiresIn = 3600) {
    const now = Date.now();
    const accessToken = tokenFor(account, now, expiresIn);
    const refreshToken = crypto.randomUUID();
    tokens.set(accessToken, account);
    refreshTokens.set(refreshToken, account);
    return {
      access_token: accessToken,
      token_type: "bearer",
      expires_in: expiresIn,
      expires_at: Math.floor(now / 1000) + expiresIn,
      refresh_token: refreshToken,
      user: userJson(account),
    };
  }

  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "access-control-expose-headers": "content-range,x-supabase-api-version",
  };
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    Response.json(body, { status, headers: { ...cors, ...headers } });

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(request) {
      const url = new URL(request.url);
      const path = url.pathname;
      requests.push(`${request.method} ${path}`);
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

      const override = overrides.get(`${request.method} ${path}`) ?? overrides.get(path);
      if (override) {
        const response = await override(request);
        for (const [key, value] of Object.entries(cors)) response.headers.set(key, value);
        return response;
      }

      const bearer = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");

      if (path === "/auth/v1/token") {
        const body = (await request.json()) as {
          email?: string;
          password?: string;
          refresh_token?: string;
        };
        if (url.searchParams.get("grant_type") === "refresh_token") {
          const account = refreshTokens.get(body.refresh_token ?? "");
          if (!account)
            return json(
              { error: "invalid_grant", error_description: "Invalid Refresh Token" },
              400,
            );
          return json(session(account));
        }
        const email = (body.email ?? "").trim().toLowerCase();
        const account = Object.values(ACCOUNTS).find((candidate) => candidate.email === email);
        if (!account || body.password !== E2E_PASSWORD) {
          const failures = (failedLogins.get(email) ?? 0) + 1;
          failedLogins.set(email, failures);
          // Mirrors Supabase Auth's own rate limit, the only brute-force control on login.
          if (failures > 5)
            return json({ code: "over_request_rate_limit", msg: "rate limited" }, 429);
          return json(
            { error: "invalid_grant", error_description: "Invalid login credentials" },
            400,
          );
        }
        return json(session(account));
      }
      if (path === "/auth/v1/user") {
        const account = tokens.get(bearer);
        if (!account) return json({ code: 401, msg: "invalid JWT" }, 401);
        return json(userJson(account));
      }
      if (path === "/auth/v1/logout") {
        tokens.delete(bearer);
        return new Response(null, { status: 204, headers: cors });
      }
      if (path.startsWith("/auth/v1/")) return json({});

      if (path === "/rest/v1/admin_user") {
        const authIds = filterValues(url.searchParams.get("auth_user_id"));
        const rowIds = filterValues(url.searchParams.get("id"));
        const accounts = Object.values(ACCOUNTS).filter(
          (candidate) =>
            Boolean(candidate.role) &&
            (!authIds || authIds.includes(candidate.id)) &&
            (!rowIds || rowIds.includes(candidate.id)),
        );
        return json(
          accounts.map((account) => ({
            id: account.id,
            auth_user_id: account.id,
            email: account.email,
            role: account.role,
            status: account.status,
            invited_at: account.createdAt ?? "2026-01-01T00:00:00Z",
            invite_sent_at: null,
            invite_accepted_at:
              account.inviteAcceptedAt === undefined
                ? "2026-01-02T00:00:00Z"
                : account.inviteAcceptedAt,
            last_invited_by: null,
            created_at: account.createdAt ?? "2026-01-01T00:00:00Z",
            updated_at: "2026-01-02T00:00:00Z",
          })),
        );
      }
      if (path === "/rest/v1/admin_onboarding_state") {
        const ids = filterValues(url.searchParams.get("auth_user_id"));
        const rows = [...onboardingStates.values()].filter(
          (row) => !ids || ids.includes(row.auth_user_id),
        );
        return json(rows, 200, {
          "content-range": rows.length ? `0-${rows.length - 1}/${rows.length}` : "*/0",
        });
      }
      const rpc = path.startsWith("/rest/v1/rpc/") ? path.slice("/rest/v1/rpc/".length) : null;
      if (rpc === "update_admin_onboarding_state") {
        const args = (await request.json()) as {
          p_actor?: string;
          p_role?: AdminRole;
          p_action?: string;
          p_step_id?: string | null;
          p_now?: string;
        };
        const role = args.p_role;
        if (!role || !(role in ONBOARDING_STEPS)) {
          return json({ message: "invalid_onboarding_role" }, 400);
        }
        const account = Object.values(ACCOUNTS).find((entry) => entry.id === args.p_actor);
        if (!account || account.status !== "active" || account.role !== role) {
          return json({ message: "onboarding_actor_denied", code: "42501" }, 403);
        }
        const allowed = ONBOARDING_STEPS[role];
        if (!["complete_step", "dismiss", "reopen"].includes(args.p_action ?? "")) {
          return json({ message: "invalid_onboarding_action" }, 400);
        }
        if (
          args.p_action === "complete_step" &&
          (!args.p_step_id || !allowed.includes(args.p_step_id))
        ) {
          return json({ message: "invalid_onboarding_step" }, 400);
        }
        const existing = onboardingStates.get(account.id);
        const sameRole = existing?.role === role;
        const steps = new Set(sameRole ? existing.completed_steps : []);
        let dismissedAt = sameRole ? existing.dismissed_at : null;
        if (args.p_action === "complete_step" && args.p_step_id) steps.add(args.p_step_id);
        if (args.p_action === "dismiss") dismissedAt = args.p_now ?? new Date().toISOString();
        if (args.p_action === "reopen") dismissedAt = null;
        const row: OnboardingStateRow = {
          auth_user_id: account.id,
          role,
          completed_steps: allowed.filter((step) => steps.has(step)),
          dismissed_at: dismissedAt,
          updated_at: args.p_now ?? new Date().toISOString(),
        };
        onboardingStates.set(account.id, row);
        return json({
          role: row.role,
          completed_steps: row.completed_steps,
          dismissed_at: row.dismissed_at,
        });
      }
      if (rpc && rpc in RPC_FIXTURES) return json(RPC_FIXTURES[rpc]);
      if (rpc) return json([]);
      if (path.startsWith("/rest/v1/")) return json([], 200, { "content-range": "*/0" });
      if (path.startsWith("/storage/v1/")) return json({ message: "not found" }, 404);
      return json({ message: "unknown fake path" }, 404);
    },
  });

  return {
    url: `http://127.0.0.1:${server.port}`,
    requests,
    memberSession: () => session(ACCOUNTS.member!),
    /** Answer `path` (optionally `"METHOD path"`) with a custom response until `reset()`. */
    respond(key: string, override: Override) {
      overrides.set(key, override);
    },
    /** Revoke every access token, as an expired or revoked session would be. */
    revokeAllTokens() {
      tokens.clear();
      refreshTokens.clear();
    },
    reset() {
      overrides.clear();
      failedLogins.clear();
      requests.length = 0;
      onboardingStates.clear();
    },
    stop() {
      server.stop(true);
    },
  };
}

export type FakeSupabase = ReturnType<typeof startFakeSupabase>;
