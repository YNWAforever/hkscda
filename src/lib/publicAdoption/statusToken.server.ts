import { createHash, randomBytes } from "node:crypto";
import type { PublicAdoptionProgress } from "./statusProgress";

export const STATUS_TOKEN_DAYS = 30;

export function hashStatusToken(rawToken: string) {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function createStatusTokenPair(random = randomBytes) {
  const rawToken = random(32).toString("base64url");
  return {
    rawToken,
    tokenHash: hashStatusToken(rawToken),
  };
}

export function statusTokenExpiry(now = () => new Date()) {
  const expiresAt = now();
  expiresAt.setDate(expiresAt.getDate() + STATUS_TOKEN_DAYS);
  return expiresAt.toISOString();
}

export function isTokenExpired(expiresAt: string, now = new Date()) {
  const expiry = Date.parse(expiresAt);
  return !Number.isFinite(expiry) || expiry <= now.getTime();
}

type AdoptionDetailRow = { questionnaire?: { jointAdoption?: unknown } };

type PublicStatusSummaryInput = {
  progress?: PublicAdoptionProgress;
  application: {
    id: string;
    created_at: string;
    applicant_name: string;
    email: string | null;
    phone: string | null;
    adoption_application_detail?: AdoptionDetailRow | AdoptionDetailRow[] | null;
  };
  preferences: Array<{
    rank: number;
    animal_name_snapshot: string;
    animal_type_snapshot: string;
  }>;
  visit: {
    date_range_start: string;
    date_range_end: string;
    preferred_time_windows: string[] | null;
    notes: string | null;
  } | null;
  token: { expires_at: string };
};

export function applicationReference(id: string) {
  return `APP-${id.slice(0, 8).toUpperCase()}`;
}

export function buildPublicStatusSummary(input: PublicStatusSummaryInput) {
  const relation = input.application.adoption_application_detail;
  const detail = Array.isArray(relation) ? relation[0] : relation;
  return {
    progress: input.progress ?? "received",
    reference: applicationReference(input.application.id),
    submittedAt: input.application.created_at,
    applicantName: input.application.applicant_name,
    contactSummary: [input.application.email, input.application.phone].filter(Boolean).join(" · "),
    ...(Boolean(detail?.questionnaire?.jointAdoption) && { jointAdoption: true }),
    rankedAnimals: [...input.preferences]
      .sort((left, right) => left.rank - right.rank)
      .map((preference) => ({
        rank: preference.rank,
        name: preference.animal_name_snapshot,
        type: preference.animal_type_snapshot,
      })),
    visitPreference: input.visit
      ? {
          dateRangeStart: input.visit.date_range_start,
          dateRangeEnd: input.visit.date_range_end,
          preferredTimeWindows: input.visit.preferred_time_windows ?? [],
          notes: input.visit.notes,
        }
      : null,
    expiresAt: input.token.expires_at,
  };
}
