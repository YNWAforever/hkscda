import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { AdminRole, AdminStatus } from "./access";
import { createSupabaseServiceClient } from "../supabase.server";
import { requestTimingContext } from "../operations/requestTiming.server";
import { getSharedIdentityCache, type SharedIdentityCache } from "./identityCache.server";
import { ADMIN_SESSION_ASSERTION_HEADER } from "./sessionAssertion";
import {
  accessTokenExpiresAt,
  accessTokenSubject,
  verifyAdminSessionAssertion,
} from "./sessionAssertion.server";

export type AdminSessionOptions = {
  activatePendingInvite?: boolean;
  /** A user payload from the same trusted provider response that issued this access token. */
  verifiedAuthUser?: { id: string; email: string };
  /** Override the shared Redis cache in tests. `null` disables it. */
  sharedIdentityCache?: SharedIdentityCache | null;
  observeTiming?: (stage: "auth" | "role" | "cache", durationMs: number) => void;
  /** Performance clock used for stage durations. */
  now?: () => number;
  /** Wall clock and TTL controls for the verified-identity cache. */
  cacheClock?: () => number;
  identityCacheTtlMs?: number;
};

export type AdminUser = {
  id: string;
  authUserId: string;
  email: string;
  role: AdminRole;
  status: AdminStatus;
};

/**
 * Keep the verified admin identity for a very short window. Every admin page fans out into
 * several parallel API calls; this cache serves repeated calls in a warm isolate and
 * deduplicates the auth + role lookup across concurrent calls from one page load. A role or
 * status change made outside this isolate becomes visible within the TTL.
 */
export const ADMIN_IDENTITY_CACHE_TTL_MS = 15_000;
const MAX_ADMIN_IDENTITY_CACHE_ENTRIES = 512;
type CachedAdminIdentity = { admin: AdminUser; expiresAt: number };
type ResolvedAdminLookup = {
  admin: AdminUser;
  sharedEpoch: number | null;
  sharedHit: boolean;
  sharedExpiresAt: number | null;
};
const identityCache = new Map<string, CachedAdminIdentity>();
const identityInFlight = new Map<string, Promise<ResolvedAdminLookup>>();
let identityCacheGeneration = 0;

function identityCacheKey(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** Forget cached verified identities between tests or after an explicit local reset. */
export function clearAdminIdentityCache() {
  identityCacheGeneration += 1;
  identityCache.clear();
  identityInFlight.clear();
}

/**
 * Drop cached identities for one account, or all accounts when omitted. The shared epoch is
 * bumped as well so other isolates reject their previously cached token hashes.
 */
export async function invalidateAdminIdentityCache(authUserId?: string): Promise<void> {
  identityCacheGeneration += 1;
  // In-flight lookups started before this invalidation must not repopulate the cache.
  identityInFlight.clear();
  if (!authUserId) {
    identityCache.clear();
  } else {
    for (const [key, entry] of identityCache) {
      if (entry.admin.authUserId === authUserId) identityCache.delete(key);
    }
  }
  const shared = getSharedIdentityCache();
  if (shared) {
    try {
      await shared.invalidateAll();
    } catch {
      console.error("Shared admin identity invalidation failed");
    }
  }
}

export async function requireAdmin(
  request: Request,
  allowedRoles: AdminRole[],
  client = createSupabaseServiceClient(),
  options: AdminSessionOptions = {},
): Promise<AdminUser> {
  const admin = await getAdminUserFromRequest(request, client, options);
  if (!allowedRoles.includes(admin.role)) {
    throw new Response("Forbidden", { status: 403 });
  }
  return admin;
}

export async function getAdminUserFromRequest(
  request: Request,
  client: SupabaseClient = createSupabaseServiceClient(),
  options: AdminSessionOptions = {},
): Promise<AdminUser> {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) {
    throw new Response("Missing authorization token", { status: 401 });
  }

  const clock = options.now ?? (() => performance.now());
  const observeTiming = (stage: "auth" | "role" | "cache", durationMs: number) => {
    try {
      (options.observeTiming ?? requestTimingContext.getStore()?.observe)?.(stage, durationMs);
    } catch {
      /* Diagnostics cannot change authorization. */
    }
  };
  const measure = async <T>(stage: "auth" | "role", operation: () => PromiseLike<T>) => {
    const start = clock();
    try {
      return await operation();
    } finally {
      observeTiming(stage, Math.max(0, clock() - start));
    }
  };

  const cacheKey = identityCacheKey(token);
  const cacheTtlMs = options.identityCacheTtlMs ?? ADMIN_IDENTITY_CACHE_TTL_MS;
  const cacheNow = options.cacheClock ?? Date.now;

  // A server-signed assertion skips the remote Supabase Auth lookup for read-only requests,
  // but never skips the current active-role check. Mutations and invite activation keep the
  // full bearer verification path.
  const assertionHeader = request.headers.get(ADMIN_SESSION_ASSERTION_HEADER);
  if (
    assertionHeader &&
    !options.activatePendingInvite &&
    (request.method === "GET" || request.method === "HEAD")
  ) {
    const assertion = await measure("auth", async () =>
      verifyAdminSessionAssertion({
        assertion: assertionHeader,
        accessToken: token,
        now: cacheNow(),
      }),
    );
    if (assertion) {
      const { data: admin, error: adminError } = await measure("role", () =>
        client
          .from("admin_user")
          .select("id,auth_user_id,email,role,status")
          .eq("auth_user_id", assertion.authUserId)
          .maybeSingle(),
      );
      if (adminError) throw adminError;
      if (!admin || admin.auth_user_id !== assertion.authUserId || admin.status !== "active") {
        throw new Response("Forbidden", { status: 403 });
      }
      return {
        id: admin.id,
        authUserId: admin.auth_user_id,
        email: admin.email,
        role: admin.role,
        status: admin.status,
      };
    }
  }

  const inFlightKey = `${cacheKey}:${options.activatePendingInvite ? "activate" : "read"}`;
  if (cacheTtlMs > 0) {
    const cacheLookupStarted = clock();
    const cached = identityCache.get(cacheKey);
    if (cached && cached.expiresAt > cacheNow()) {
      // Refresh insertion order so size eviction remains least-recently-used.
      identityCache.delete(cacheKey);
      identityCache.set(cacheKey, cached);
      observeTiming("cache", Math.max(0, clock() - cacheLookupStarted));
      return { ...cached.admin };
    }
    if (cached) identityCache.delete(cacheKey);

    const inFlight = identityInFlight.get(inFlightKey);
    if (inFlight) {
      const shared = await inFlight;
      observeTiming("cache", Math.max(0, clock() - cacheLookupStarted));
      return { ...shared.admin };
    }
  }

  const sharedCache =
    cacheTtlMs > 0 && options.sharedIdentityCache !== null
      ? (options.sharedIdentityCache ?? getSharedIdentityCache())
      : null;

  const resolve = async (): Promise<AdminUser> => {
    const verifiedUser =
      options.verifiedAuthUser &&
      accessTokenSubject(token) === options.verifiedAuthUser.id &&
      options.verifiedAuthUser.email
        ? options.verifiedAuthUser
        : null;
    let user: { id: string; email: string };
    if (verifiedUser) {
      user = verifiedUser;
    } else {
      const {
        data: { user: authUser },
        error: userError,
      } = await measure("auth", () => client.auth.getUser(token));
      if (userError || !authUser?.id || !authUser.email) {
        throw new Response("Invalid authorization token", { status: 401 });
      }
      user = { id: authUser.id, email: authUser.email };
    }

    const { data: admin, error: adminError } = await measure("role", () =>
      client
        .from("admin_user")
        .select("id,auth_user_id,email,role,status")
        .eq("auth_user_id", user.id)
        .maybeSingle(),
    );

    if (adminError) throw adminError;
    if (!admin || admin.status === "disabled") {
      throw new Response("Forbidden", { status: 403 });
    }

    if (admin.status === "pending") {
      if (!options.activatePendingInvite) {
        throw new Response("Forbidden", { status: 403 });
      }

      const { data: activated, error: activateError } = await client.rpc(
        "activate_admin_invite_with_audit",
        { p_auth_user_id: user.id },
      );
      if (activateError) {
        if (
          activateError.code === "P0001" &&
          (activateError.message === "admin_user_not_found" ||
            activateError.message === "invalid_status_transition")
        ) {
          throw new Response("Forbidden", { status: 403 });
        }
        throw activateError;
      }
      if (!activated) throw new Error("Admin invite activation returned no user");

      return {
        id: activated.id,
        authUserId: activated.auth_user_id,
        email: activated.email,
        role: activated.role,
        status: activated.status,
      };
    }

    return {
      id: admin.id,
      authUserId: admin.auth_user_id,
      email: admin.email,
      role: admin.role,
      status: admin.status,
    };
  };

  let resolved: AdminUser;
  if (cacheTtlMs > 0) {
    const generation = identityCacheGeneration;
    const pending = (async (): Promise<ResolvedAdminLookup> => {
      let sharedEpoch: number | null = null;
      if (sharedCache) {
        const sharedLookupStarted = clock();
        try {
          const lookup = await sharedCache.lookup(cacheKey);
          sharedEpoch = lookup.epoch;
          const entry = lookup.entry;
          if (
            entry &&
            entry.epoch === lookup.epoch &&
            entry.expiresAt > cacheNow() &&
            entry.admin.status === "active"
          ) {
            observeTiming("cache", Math.max(0, clock() - sharedLookupStarted));
            return {
              admin: { ...entry.admin },
              sharedEpoch,
              sharedHit: true,
              sharedExpiresAt: entry.expiresAt,
            };
          }
        } catch {
          // Shared cache is an optimization; a Redis outage falls back to local auth + role.
        }
      }
      return {
        admin: await resolve(),
        sharedEpoch,
        sharedHit: false,
        sharedExpiresAt: null,
      };
    })();
    identityInFlight.set(inFlightKey, pending);
    let result: ResolvedAdminLookup;
    try {
      result = await pending;
    } finally {
      if (identityInFlight.get(inFlightKey) === pending) identityInFlight.delete(inFlightKey);
    }
    resolved = result.admin;
    const tokenExpiresAt = accessTokenExpiresAt(token);
    const expiresAt = Math.min(
      cacheNow() + cacheTtlMs,
      tokenExpiresAt === null ? Number.POSITIVE_INFINITY : tokenExpiresAt,
      result.sharedExpiresAt ?? Number.POSITIVE_INFINITY,
    );
    if (
      resolved.status === "active" &&
      identityCacheGeneration === generation &&
      expiresAt > cacheNow()
    ) {
      if (identityCache.has(cacheKey)) identityCache.delete(cacheKey);
      if (identityCache.size >= MAX_ADMIN_IDENTITY_CACHE_ENTRIES) {
        const oldest = identityCache.keys().next().value;
        if (oldest !== undefined) identityCache.delete(oldest);
      }
      identityCache.set(cacheKey, { admin: resolved, expiresAt });
      if (sharedCache && !result.sharedHit && result.sharedEpoch !== null) {
        const ttlMs = expiresAt - cacheNow();
        if (ttlMs > 0) {
          try {
            await sharedCache.store(
              cacheKey,
              { admin: resolved, expiresAt, epoch: result.sharedEpoch },
              ttlMs,
            );
          } catch {
            // Keep the local cache entry when Redis is unavailable.
          }
        }
      }
    }
  } else {
    resolved = await resolve();
  }
  return { ...resolved };
}
