import { Redis } from "@upstash/redis";

import type { AdminRole, AdminStatus } from "./access";

/**
 * Short-lived verified-admin identities shared across serverless isolates.
 *
 * Local in-memory caching cannot serve parallel page fan-out when Vercel routes each request to
 * a different isolate. This store keys entries by a SHA-256 token hash and invalidates all
 * entries through a monotonically increasing epoch, so an old entry written after a role change
 * or sign-out is never accepted.
 */
export type SharedAdminIdentity = {
  id: string;
  authUserId: string;
  email: string;
  role: AdminRole;
  status: AdminStatus;
};

export type SharedIdentityEntry = {
  admin: SharedAdminIdentity;
  expiresAt: number;
  epoch: number;
};

export type SharedIdentityLookup = {
  entry: SharedIdentityEntry | null;
  epoch: number;
};

export type SharedIdentityCache = {
  lookup(tokenHash: string): Promise<SharedIdentityLookup>;
  store(tokenHash: string, entry: SharedIdentityEntry, ttlMs: number): Promise<void>;
  invalidateAll(): Promise<void>;
};

const IDENTITY_PREFIX = "admin:identity:v1:identity:";
const EPOCH_KEY = "admin:identity:v1:epoch";
const ADMIN_ROLES = new Set<AdminRole>(["staff", "treasurer", "admin"]);

function identityKey(tokenHash: string) {
  return `${IDENTITY_PREFIX}${tokenHash}`;
}

function parseEpoch(raw: unknown): number {
  const value = typeof raw === "number" ? raw : Number(raw ?? 0);
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function parseEntry(raw: unknown): SharedIdentityEntry | null {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<SharedIdentityEntry>;
  const admin = candidate.admin as Partial<SharedAdminIdentity> | undefined;
  if (
    !admin ||
    typeof admin.id !== "string" ||
    typeof admin.authUserId !== "string" ||
    typeof admin.email !== "string" ||
    admin.status !== "active" ||
    typeof admin.role !== "string" ||
    !ADMIN_ROLES.has(admin.role as AdminRole) ||
    typeof candidate.expiresAt !== "number" ||
    typeof candidate.epoch !== "number"
  ) {
    return null;
  }
  return {
    admin: {
      id: admin.id,
      authUserId: admin.authUserId,
      email: admin.email,
      role: admin.role as AdminRole,
      status: admin.status,
    },
    expiresAt: candidate.expiresAt,
    epoch: candidate.epoch,
  };
}

export function createUpstashSharedIdentityCache(redis: Redis): SharedIdentityCache {
  return {
    async lookup(tokenHash) {
      const [rawEntry, rawEpoch] = await redis.mget<Array<string | null>>([
        identityKey(tokenHash),
        EPOCH_KEY,
      ]);
      return {
        entry: parseEntry(rawEntry),
        epoch: parseEpoch(rawEpoch),
      };
    },
    async store(tokenHash, entry, ttlMs) {
      await redis.set(identityKey(tokenHash), JSON.stringify(entry), {
        px: Math.max(1000, Math.ceil(ttlMs)),
      });
    },
    async invalidateAll() {
      await redis.incr(EPOCH_KEY);
    },
  };
}

let cachedShared: SharedIdentityCache | null | undefined;

export function setSharedIdentityCacheForTests(cache: SharedIdentityCache | null | undefined) {
  cachedShared = cache;
}

export function getSharedIdentityCache(): SharedIdentityCache | null {
  if (cachedShared !== undefined) return cachedShared;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  cachedShared =
    url && token
      ? createUpstashSharedIdentityCache(
          new Redis({
            url,
            token,
            automaticDeserialization: false,
            retry: { retries: 0 },
          }),
        )
      : null;
  return cachedShared;
}
