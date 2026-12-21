import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

export type CoverageAccountState = "active" | "pending" | "disabled" | "removed";

export type CoverageDomainKind = "adoption" | "supporter" | "sponsorship";

export type CoverageOwner = {
  ownerId: string;
  email: string;
  role: string;
  accountState: CoverageAccountState;
  count: number;
  overdueCount: number | null;
  oldestAt: string | null;
};

type CoverageDomainBase = {
  handoffAllowed: boolean;
  unassignedCount: number;
  inactiveAssignedCount: number;
  oldestUnassignedAt: string | null;
  oldestInactiveAt: string | null;
  owners: CoverageOwner[];
};

export type AdoptionCoverage = CoverageDomainBase & {
  domain: "adoption";
  totalOpenCount: number;
  overdueCount: number;
  oldestOpenAt: string | null;
  oldestOverdueDueAt: string | null;
};

export type SupporterCoverage = CoverageDomainBase & {
  domain: "supporter";
  totalCount: number;
};

export type SponsorshipCoverage = CoverageDomainBase & {
  domain: "sponsorship";
  totalOpenCount: number;
  oldestOpenAt: string | null;
};

export type CoverageDomain = AdoptionCoverage | SupporterCoverage | SponsorshipCoverage;

export type TeamCoverage = {
  generatedAt: string;
  domains: CoverageDomain[];
};

export type TeamCoverageRepository = {
  read(actorAuthUserId: string): Promise<TeamCoverage>;
};

const countSchema = z.number().int().nonnegative().max(2_000_000_000);
const nullableText = z.string().max(80).nullable();

const ownerSchema = z
  .object({
    ownerId: z.string().uuid(),
    email: z.string().max(320),
    role: z.string().max(40),
    accountState: z.enum(["active", "pending", "disabled", "removed"]),
    count: countSchema,
    overdueCount: countSchema.nullable(),
    oldestAt: nullableText,
  })
  .strict();

const baseShape = {
  handoffAllowed: z.boolean(),
  unassignedCount: countSchema,
  inactiveAssignedCount: countSchema,
  oldestUnassignedAt: nullableText,
  oldestInactiveAt: nullableText,
  owners: z.array(ownerSchema).max(500),
};

const coverageSchema = z
  .object({
    generatedAt: z.string().max(80),
    domains: z
      .array(
        z.discriminatedUnion("domain", [
          z
            .object({
              domain: z.literal("adoption"),
              totalOpenCount: countSchema,
              overdueCount: countSchema,
              oldestOpenAt: nullableText,
              oldestOverdueDueAt: nullableText,
              ...baseShape,
            })
            .strict(),
          z
            .object({
              domain: z.literal("supporter"),
              totalCount: countSchema,
              ...baseShape,
            })
            .strict(),
          z
            .object({
              domain: z.literal("sponsorship"),
              totalOpenCount: countSchema,
              oldestOpenAt: nullableText,
              ...baseShape,
            })
            .strict(),
        ]),
      )
      .max(6),
  })
  .strict();

/**
 * Strict allowlist for the coverage payload. Counts, timestamps and owner directory
 * fields only: no notes, contact details, payment references or record titles can pass
 * through even if the RPC later grows a field.
 */
export function sanitizeTeamCoverage(raw: unknown): TeamCoverage {
  return coverageSchema.parse(raw);
}

export function createSupabaseTeamCoverageRepository(
  client: SupabaseClient,
): TeamCoverageRepository {
  return {
    async read(actorAuthUserId) {
      const { data, error } = await client.rpc("admin_team_coverage", {
        p_actor: actorAuthUserId,
      });
      if (error) throw error;
      return sanitizeTeamCoverage(data);
    },
  };
}
