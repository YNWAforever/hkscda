import type { SupabaseClient } from "@supabase/supabase-js";

import { selectReviewTargetProof } from "./proofReview";
import type { CandidateAnimalState } from "./autoAssign";

import type {
  AssignmentEndReason,
  CancelPledgeInput,
  PaymentProofRecord,
  PledgeAnimalPreference,
  PledgeAuditEntry,
  PledgeDetail,
  PledgeListSearch,
  PledgeSummary,
  RecordPledgePaymentRepoInput,
  SponsorshipAssignmentRecord,
  SponsorshipPeriodRecord,
  ReviewPledgeProofInput,
  ProofReviewResult,
} from "./types";

type PledgeRow = {
  contact_submission?: PledgeDetail["contactSubmission"];
  id: string;
  supporter_id: string;
  monthly_tier: PledgeSummary["monthlyTier"];
  amount_cents: number;
  currency: string;
  language: PledgeSummary["language"];
  notes: string | null;
  status: PledgeSummary["status"];
  created_at: string;
  updated_at: string;
  followup_assignee_user_id?: string | null;
  followup_version?: number | string;
};

type SupporterRow = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
};

type PreferenceRow = {
  id: string;
  pledge_id: string;
  rank: number;
  sponsor_animal_id: string | null;
  animal_name_snapshot: string;
  /** Embedded by the detail query. Absent on queries that do not ask for it. */
  animal?: EmbeddedAnimalEmbed;
};

/**
 * A to-one embed as it may be typed or returned. PostgREST returns an object,
 * but supabase-js's select-string inference types the same embed as an array,
 * so both shapes are accepted and normalised in one place rather than forcing
 * the result through an `unknown` cast at every call site.
 */
type EmbeddedAnimalEmbed = EmbeddedAnimalRow | EmbeddedAnimalRow[] | null;

/**
 * The internal-profile columns that say the animal has left. Both live only
 * here: `animals.status` has no deceased value at all, and the adoptions
 * internal-profile form writes `adopted_at` without touching `animals.status`.
 */
type InternalProfileEmbedRow = {
  deceased_at: string | null;
  adopted_at: string | null;
};

type EmbeddedAnimalRow = {
  sponsorship_eligible: boolean;
  status: CandidateAnimalState["status"];
  retired_at: string | null;
  publication_state: CandidateAnimalState["publicationState"];
  animal_profile_internal: InternalProfileEmbedRow | InternalProfileEmbedRow[] | null;
};

type ProofRow = {
  revision: number;
  id: string;
  pledge_id: string;
  storage_path: string | null;
  file_name: string | null;
  file_type: string | null;
  file_size: number | null;
  payment_method: string;
  reference: string | null;
  amount_cents: number;
  payment_date: string;
  review_status: PaymentProofRecord["reviewStatus"];
  source: PaymentProofRecord["source"];
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
};

type PeriodRow = {
  id: string;
  pledge_id: string;
  period_month: string;
  committed_cents: number;
};

type AllocationRow = {
  id: string;
  period_id: string;
  proof_id: string;
  amount_cents: number;
  reverses_allocation_id: string | null;
  note: string | null;
  created_at: string;
};

type AuditRow = {
  id: string;
  actor_user_id: string | null;
  action: string;
  entity_id: string;
  detail: Record<string, unknown> | null;
  timestamp: string;
};

type AssignmentRow = {
  id: string;
  pledge_id: string;
  animal_id: string | null;
  animal_name_snapshot: string;
  started_on: string;
  ended_on: string | null;
  end_reason: SponsorshipAssignmentRecord["endReason"];
  note: string | null;
  end_note: string | null;
  /**
   * The assigned animal, embedded by the detail query. Read from the animal
   * itself rather than from the supporter's ranked preferences: only the first
   * animal is auto-confirmed from that shortlist, so any animal a staff member
   * adds by hand afterwards appears nowhere in it.
   */
  animal?: EmbeddedAnimalEmbed;
};

const PLEDGE_SEARCH_CANDIDATE_LIMIT = 1000;
/** Ids per `.in()` filter, so the request URL stays bounded (~37 bytes per uuid). */
const PLEDGE_ID_CHUNK_SIZE = 100;
const PLEDGE_SEARCH_TOO_BROAD_ERROR = "Pledge search matches too many records";

function assertPledgeSearchCandidateCount(count: number | null) {
  if (count === null || count > PLEDGE_SEARCH_CANDIDATE_LIMIT) {
    throw new Error(PLEDGE_SEARCH_TOO_BROAD_ERROR);
  }
}

function unique(values: Array<string | null | undefined>) {
  return [...new Set(values.filter(Boolean) as string[])];
}

function escapeLike(value: string) {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

function sanitizeOrLikeValue(value: string) {
  // PostgREST .or() uses comma and parentheses for grammar, so keep search terms literal.
  return escapeLike(
    value
      .replace(/[(),]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\s+([%_])/g, "$1"),
  );
}

// Matches the human-facing reference format from `pledgeReference()`
// (src/lib/sponsorship/statusSummary.ts): "SP-" followed by the first 8 hex
// characters of the pledge id with dashes removed, which is always exactly
// the id's first dash-delimited segment. Only queries shaped like a
// reference (optionally partial) are treated as an id search; anything else
// (e.g. a supporter name) yields null and only the supporter-name/email
// branch runs.
const REFERENCE_QUERY_PATTERN = /^sp-?([0-9a-f]{1,8})$/i;

function referenceSearchHexPrefix(q: string): string | null {
  const match = REFERENCE_QUERY_PATTERN.exec(q.trim());
  if (!match) return null;
  return match[1].toLowerCase();
}

/**
 * Resolves the set of pledge ids that match a free-text search (`q`) against
 * the pledge's human-facing reference and the linked supporter's name/email.
 * Resolving ids up front lets the caller apply the filter in the SQL query
 * (via `.in()`) so that `count: "exact"` and pagination stay correct for
 * matches that fall outside the current page window.
 */
async function readPledgeSearchIds(
  readPage: (from: number) => Promise<{ data: unknown; error: unknown; count: number | null }>,
): Promise<string[]> {
  const ids: string[] = [];
  let from = 0;
  let total = 0;
  do {
    const { data, error, count } = await readPage(from);
    if (error) throw error;
    assertPledgeSearchCandidateCount(count);
    const batch = (data ?? []) as Array<{ id: string }>;
    if (batch.length === 0 && from < (count ?? 0)) {
      throw new Error("Pledge search candidates were not all returned");
    }
    ids.push(...batch.map((row) => row.id));
    from += batch.length;
    total = count ?? from;
  } while (from < total);
  return ids;
}

async function searchPledgeIds(client: SupabaseClient, q: string): Promise<string[]> {
  const like = `%${sanitizeOrLikeValue(q)}%`;
  const hexPrefix = referenceSearchHexPrefix(q);

  const [directIds, supporterIds] = await Promise.all([
    hexPrefix
      ? readPledgeSearchIds(
          async (from) =>
            await client
              .from("sponsorship_pledge")
              .select("id", { count: "exact" })
              // UUIDs sharing the displayed prefix occupy one inclusive range.
              .gte("id", hexPrefix.padEnd(8, "0") + "-0000-0000-0000-000000000000")
              .lte("id", hexPrefix.padEnd(8, "f") + "-ffff-ffff-ffff-ffffffffffff")
              .order("id", { ascending: true })
              .range(from, from + 999),
        )
      : Promise.resolve([] as string[]),
    readPledgeSearchIds(
      async (from) =>
        await client
          .from("supporter")
          .select("id", { count: "exact" })
          .or("name.ilike." + like + ",email.ilike." + like)
          .order("id", { ascending: true })
          .range(from, from + 999),
    ),
  ]);

  if (supporterIds.length === 0) return unique(directIds);

  const pledgeIdsBySupporter: string[] = [];
  for (let from = 0; from < supporterIds.length; from += 100) {
    const ids = await readPledgeSearchIds(
      async (offset) =>
        await client
          .from("sponsorship_pledge")
          .select("id", { count: "exact" })
          .in("supporter_id", supporterIds.slice(from, from + 100))
          .order("id", { ascending: true })
          .range(offset, offset + 999),
    );
    pledgeIdsBySupporter.push(...ids);
    if (unique([...directIds, ...pledgeIdsBySupporter]).length > PLEDGE_SEARCH_CANDIDATE_LIMIT) {
      throw new Error(PLEDGE_SEARCH_TOO_BROAD_ERROR);
    }
  }

  const merged = unique([...directIds, ...pledgeIdsBySupporter]);
  return merged;
}

function mapProof(row: ProofRow): PaymentProofRecord {
  return {
    id: row.id,
    pledgeId: row.pledge_id,
    revision: row.revision,
    storagePath: row.storage_path,
    fileName: row.file_name,
    fileType: row.file_type,
    fileSize: row.file_size,
    paymentMethod: row.payment_method,
    reference: row.reference,
    amountCents: row.amount_cents,
    paymentDate: row.payment_date,
    reviewStatus: row.review_status,
    source: row.source,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    reviewNote: row.review_note,
    createdAt: row.created_at,
  };
}

/**
 * Joins months to the payments attributed to them. `allocatedCents` is summed
 * here rather than stored on the period: one number, derived, so the ledger and
 * the month can never disagree. A reversal carries a negative amount, so the
 * same sum handles refunds without a second code path.
 */
function mapPeriods(periodRows: PeriodRow[], allocationRows: AllocationRow[]) {
  const byPeriod = new Map<string, AllocationRow[]>();
  for (const row of allocationRows) {
    const bucket = byPeriod.get(row.period_id);
    if (bucket) bucket.push(row);
    else byPeriod.set(row.period_id, [row]);
  }

  return periodRows.map((row) => {
    const rows = byPeriod.get(row.id) ?? [];
    const allocatedCents = rows.reduce((sum, a) => sum + a.amount_cents, 0);
    return {
      id: row.id,
      periodMonth: row.period_month,
      committedCents: row.committed_cents,
      allocatedCents,
      outstandingCents: Math.max(0, row.committed_cents - allocatedCents),
      allocations: rows.map((a) => ({
        id: a.id,
        proofId: a.proof_id,
        amountCents: a.amount_cents,
        reversesAllocationId: a.reverses_allocation_id,
        note: a.note,
        createdAt: a.created_at,
      })),
    } satisfies SponsorshipPeriodRecord;
  });
}

/**
 * PostgREST's embedded animal row, as both the ranked preferences and the
 * confirmed assignments carry it. Shared so the two can never disagree about
 * what an animal's state is.
 */
function mapEmbeddedAnimalState(
  embed: EmbeddedAnimalEmbed | undefined,
): CandidateAnimalState | null {
  const embedded = Array.isArray(embed) ? (embed[0] ?? null) : embed;
  if (!embedded) return null;
  // PostgREST returns an embedded 1:1 as an array or an object depending on
  // the relationship; absence means nothing was recorded, not that the animal
  // died or went home.
  const internal = Array.isArray(embedded.animal_profile_internal)
    ? (embedded.animal_profile_internal[0] ?? null)
    : embedded.animal_profile_internal;
  return {
    sponsorshipEligible: embedded.sponsorship_eligible,
    status: embedded.status,
    retiredAt: embedded.retired_at,
    publicationState: embedded.publication_state,
    deceasedAt: internal?.deceased_at ?? null,
    // A second, independent adoption signal: the adoptions internal-profile
    // form writes this and leaves `animals.status` alone, so an animal that
    // has gone home can still read `status = 'available'`.
    adoptedAt: internal?.adopted_at ?? null,
  };
}

/**
 * Open assignments first, then ended ones newest-first. Open ones are what
 * staff act on; ended ones stay visible as history rather than disappearing.
 *
 * `reviewReason` is derived by the service from `animalState`, which is read
 * off the assigned animal itself. The repository does not guess it.
 */
function mapAssignments(rows: AssignmentRow[]): SponsorshipAssignmentRecord[] {
  const mapped: SponsorshipAssignmentRecord[] = rows.map((row) => ({
    id: row.id,
    animalId: row.animal_id,
    animalNameSnapshot: row.animal_name_snapshot,
    startedOn: row.started_on,
    endedOn: row.ended_on,
    endReason: row.end_reason,
    note: row.note,
    endNote: row.end_note,
    animalState: mapEmbeddedAnimalState(row.animal),
    reviewReason: null,
  }));

  return mapped.sort((a, b) => {
    if ((a.endedOn === null) !== (b.endedOn === null)) return a.endedOn === null ? -1 : 1;
    if (a.endedOn && b.endedOn && a.endedOn !== b.endedOn) return a.endedOn < b.endedOn ? 1 : -1;
    return a.startedOn < b.startedOn ? 1 : -1;
  });
}

function mapPreference(row: PreferenceRow): PledgeAnimalPreference {
  return {
    id: row.id,
    rank: row.rank,
    animalId: row.sponsor_animal_id,
    animalNameSnapshot: row.animal_name_snapshot,
    animalState: mapEmbeddedAnimalState(row.animal),
  };
}

function mapAudit(row: AuditRow): PledgeAuditEntry {
  return {
    id: row.id,
    actorUserId: row.actor_user_id,
    action: row.action,
    detail: row.detail ?? {},
    timestamp: row.timestamp,
  };
}

function mapSummary(row: PledgeRow, supporters: Map<string, SupporterRow>): PledgeSummary {
  const supporter = supporters.get(row.supporter_id);
  const followupVersion = Number(row.followup_version);
  return {
    id: row.id,
    supporterId: row.supporter_id,
    supporterName: supporter?.name ?? row.supporter_id,
    supporterEmail: supporter?.email ?? null,
    monthlyTier: row.monthly_tier,
    amountCents: row.amount_cents,
    currency: row.currency,
    language: row.language,
    status: row.status,
    followupAssigneeUserId: row.followup_assignee_user_id ?? null,
    followupVersion:
      Number.isSafeInteger(followupVersion) && followupVersion > 0 ? followupVersion : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function loadSupportersByIds(client: SupabaseClient, ids: string[]) {
  const uniqueIds = unique(ids);
  if (uniqueIds.length === 0) return new Map<string, SupporterRow>();

  const { data, error } = await client
    .from("supporter")
    .select("id,name,email,phone")
    .in("id", uniqueIds);
  if (error) throw error;

  return new Map(((data ?? []) as SupporterRow[]).map((row) => [row.id, row]));
}

export type SponsorshipAdminRepository = {
  listPledges(input: PledgeListSearch): Promise<{ pledges: PledgeSummary[]; total: number }>;
  getPledgeDetail(id: string): Promise<PledgeDetail | null>;
  getProofSigningInfo(
    pledgeId: string,
    proofId: string,
    expectedRevision: number,
  ): Promise<{ storagePath: string; fileName: string | null } | null>;
  recordPayment(input: RecordPledgePaymentRepoInput): Promise<{ id: string }>;
  reviewProof(
    input: ReviewPledgeProofInput & {
      pledgeId: string;
      actorUserId: string;
      /** The animal to confirm on a first approval, or null. */
      assignAnimalId?: string | null;
    },
  ): Promise<ProofReviewResult>;
  cancelPledge(input: CancelPledgeInput & { pledgeId: string; actorUserId: string }): Promise<void>;
  allocateProof(input: AllocateProofInput): Promise<AllocateProofResult>;
  assignAnimal(input: AssignAnimalRepoInput): Promise<{ id: string }>;
  endAssignment(input: EndAssignmentRepoInput): Promise<void>;
};

export type AssignAnimalRepoInput = {
  pledgeId: string;
  animalId: string;
  actorUserId: string;
  note: string | null;
};

export type EndAssignmentRepoInput = {
  assignmentId: string;
  actorUserId: string;
  reason: AssignmentEndReason;
  note: string | null;
};

export type AllocateProofInput = {
  proofId: string;
  actorUserId: string;
  allocations: Array<{ periodMonth: string; amountCents: number }>;
};

export type AllocateProofResult = {
  /** `already_allocated` means a previous attempt had committed — not an error. */
  status: "allocated" | "already_allocated";
  allocatedCents: number;
};

export function createSupabaseSponsorshipAdminRepository(
  client: SupabaseClient,
): SponsorshipAdminRepository {
  return {
    async listPledges(input) {
      const from = (input.page - 1) * input.pageSize;
      const selection: string =
        input.proof === "pending" ? "*,sponsorship_payment_proof!inner(id)" : "*";
      function filtered<
        Q extends {
          eq: (column: string, value: unknown) => Q;
          is: (column: string, value: unknown) => Q;
        },
      >(query: Q) {
        let next = query;
        if (input.status) next = next.eq("status", input.status);
        if (input.proof === "pending") {
          next = next.eq("sponsorship_payment_proof.review_status", "pending");
        }
        if (input.owner === "unassigned") next = next.is("followup_assignee_user_id", null);
        if (input.owner === "user") next = next.eq("followup_assignee_user_id", input.ownerUser);
        return next;
      }

      let rows: PledgeRow[];
      let total: number;
      if (input.q) {
        const candidateIds = await searchPledgeIds(client, input.q);
        if (candidateIds.length === 0) return { pledges: [], total: 0 };
        // Up to PLEDGE_SEARCH_CANDIDATE_LIMIT ids: one `.in()` of them all put up to ~39 KB
        // of encoded uuids in the request URL, past what the API gateway accepts, so a broad
        // search (a common email domain) failed. Read bounded chunks, then order and page here.
        const matched: PledgeRow[] = [];
        for (let index = 0; index < candidateIds.length; index += PLEDGE_ID_CHUNK_SIZE) {
          const chunk = candidateIds.slice(index, index + PLEDGE_ID_CHUNK_SIZE);
          let offset = 0;
          let chunkTotal = 0;
          do {
            const { data, error, count } = await filtered(
              client
                .from("sponsorship_pledge")
                .select(selection, { count: "exact" })
                .in("id", chunk)
                .order("id", { ascending: true })
                .range(offset, offset + 999),
            );
            if (error) throw error;
            const batch = (data ?? []) as unknown as PledgeRow[];
            chunkTotal = count ?? offset + batch.length;
            if (batch.length === 0 && offset < chunkTotal) {
              throw new Error("Pledge search rows were not all returned");
            }
            matched.push(...batch);
            offset += batch.length;
          } while (offset < chunkTotal);
        }
        const ordered = [...new Map(matched.map((row) => [row.id, row])).values()].sort(
          (left, right) =>
            right.created_at.localeCompare(left.created_at) ||
            (left.id < right.id ? 1 : left.id > right.id ? -1 : 0),
        );
        rows = ordered.slice(from, from + input.pageSize);
        total = ordered.length;
      } else {
        const { data, error, count } = await filtered(
          client
            .from("sponsorship_pledge")
            .select(selection, { count: "exact" })
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, from + input.pageSize - 1),
        );
        if (error) throw error;
        // The conditional embedded PostgREST select retains every pledge column;
        // Supabase's string parser cannot infer a conditional select expression.
        rows = (data ?? []) as unknown as PledgeRow[];
        total = count ?? rows.length;
      }
      const supporters = await loadSupportersByIds(
        client,
        rows.map((row) => row.supporter_id),
      );

      const summaries = rows.map((row) => mapSummary(row, supporters));

      return { pledges: summaries, total };
    },

    async getPledgeDetail(id) {
      const { data: pledgeData, error: pledgeError } = await client
        .from("sponsorship_pledge")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (pledgeError) throw pledgeError;
      if (!pledgeData) return null;

      const row = pledgeData as PledgeRow;

      const [
        supporters,
        preferencesResult,
        proofResult,
        auditResult,
        periodResult,
        assignmentResult,
      ] = await Promise.all([
        loadSupportersByIds(client, [row.supporter_id]),
        client
          .from("sponsorship_preference")
          .select(
            "*,animal:sponsor_animal_id(sponsorship_eligible,status,retired_at,publication_state,animal_profile_internal(deceased_at,adopted_at))",
          )
          .eq("pledge_id", id)
          .order("rank", { ascending: true }),
        // Newest-first, because this is the history list staff read. It is NOT
        // the review order: `currentProof` below is chosen by
        // `selectReviewTargetProof`, which must agree with
        // review_sponsorship_payment_proof's own `order by created_at asc, id
        // asc` — see proofReview.ts for why the queue drains oldest-first.
        client
          .from("sponsorship_payment_proof")
          .select("*")
          .eq("pledge_id", id)
          .order("created_at", { ascending: false }),
        client
          .from("audit_log")
          .select("id,actor_user_id,action,entity_id,detail,timestamp")
          .eq("entity_id", id)
          .order("timestamp", { ascending: false })
          .limit(20),
        // The monthly ledger, oldest month first — months read as a sequence,
        // unlike the proof history, which reads newest-first.
        client
          .from("sponsorship_period")
          .select("id,pledge_id,period_month,committed_cents")
          .eq("pledge_id", id)
          .order("period_month", { ascending: true }),
        client
          .from("sponsorship_assignment")
          .select(
            "id,pledge_id,animal_id,animal_name_snapshot,started_on,ended_on,end_reason,note,end_note,animal:animal_id(sponsorship_eligible,status,retired_at,publication_state,animal_profile_internal(deceased_at,adopted_at))",
          )
          .eq("pledge_id", id),
      ]);
      if (preferencesResult.error) throw preferencesResult.error;
      if (proofResult.error) throw proofResult.error;
      if (auditResult.error) throw auditResult.error;
      if (periodResult.error) throw periodResult.error;
      if (assignmentResult.error) throw assignmentResult.error;

      const periodRows = (periodResult.data ?? []) as PeriodRow[];
      // Allocations are fetched separately rather than through a nested select:
      // a pledge with no months must still return an empty ledger, not fail.
      const allocationResult = periodRows.length
        ? await client
            .from("sponsorship_payment_allocation")
            .select("id,period_id,proof_id,amount_cents,reverses_allocation_id,note,created_at")
            .in(
              "period_id",
              periodRows.map((row) => row.id),
            )
            .order("created_at", { ascending: true })
        : { data: [] as AllocationRow[], error: null };
      if (allocationResult.error) throw allocationResult.error;

      const preferences = ((preferencesResult.data ?? []) as PreferenceRow[]).map(mapPreference);
      const proofRows = (proofResult.data ?? []) as ProofRow[];
      const proofHistory = proofRows.map(mapProof);
      const auditLog = ((auditResult.data ?? []) as AuditRow[]).map(mapAudit);

      return {
        ...mapSummary(row, supporters),
        notes: row.notes,
        contactSubmission: row.contact_submission ?? null,
        supporterPhone: supporters.get(row.supporter_id)?.phone ?? null,
        preferences,
        proofHistory,
        currentProof: selectReviewTargetProof(proofHistory),
        periods: mapPeriods(periodRows, (allocationResult.data ?? []) as AllocationRow[]),
        assignments: mapAssignments((assignmentResult.data ?? []) as AssignmentRow[]),
        // The repository reports the raw fact; the service decides whether it
        // amounts to "needs a person", because that also depends on status.
        needsAnimal: false,
        recentAuditLog: auditLog,
      } satisfies PledgeDetail;
    },

    async getProofSigningInfo(pledgeId, proofId, expectedRevision) {
      const { data, error } = await client
        .from("sponsorship_payment_proof")
        .select("storage_path,file_name")
        .eq("pledge_id", pledgeId)
        .eq("id", proofId)
        .eq("revision", expectedRevision)
        .maybeSingle();
      if (error) throw error;
      if (!data?.storage_path) return null;
      return { storagePath: data.storage_path, fileName: data.file_name };
    },

    async recordPayment(input) {
      const { idempotencyKey, actorUserId, pledgeId, ...payment } = input;
      const { data, error } = await client.rpc("record_exact_sponsorship_payment_proof", {
        p_actor: actorUserId,
        p_pledge: pledgeId,
        p_key: idempotencyKey,
        p_payment: payment,
      });
      if (error) throw error;
      return { id: data as string };
    },

    async reviewProof(input) {
      const { data, error } = await client.rpc("review_exact_sponsorship_payment_proof", {
        p_pledge_id: input.pledgeId,
        p_proof_id: input.proofId,
        p_expected_revision: input.expectedRevision,
        p_idempotency_key: input.idempotencyKey,
        p_decision: input.decision,
        p_actor_user_id: input.actorUserId,
        p_note: input.note ?? null,
        p_assign_animal_id: input.assignAnimalId ?? null,
      });
      if (error) throw error;
      if (data.kind !== "reviewed")
        throw Response.json(
          { error: "付款證明或審批資料已更新，請重新載入。", code: data.kind },
          {
            status: data.kind === "not_found" ? 404 : 409,
            headers: { "cache-control": "no-store" },
          },
        );
      return data as ProofReviewResult;
    },

    async allocateProof(input) {
      const { data, error } = await client.rpc("allocate_sponsorship_payment_with_audit", {
        p_proof_id: input.proofId,
        p_actor_user_id: input.actorUserId,
        p_allocations: input.allocations,
      });
      if (error) throw error;

      const result = (data ?? {}) as { status?: string; allocatedCents?: number };
      return {
        status: result.status === "already_allocated" ? "already_allocated" : "allocated",
        allocatedCents: result.allocatedCents ?? 0,
      };
    },

    async cancelPledge(input) {
      const { error } = await client.rpc("cancel_sponsorship_pledge", {
        p_pledge_id: input.pledgeId,
        p_actor_user_id: input.actorUserId,
        p_note: input.note ?? null,
      });
      if (error) throw error;
    },

    async assignAnimal(input) {
      const { data, error } = await client.rpc("assign_sponsorship_animal_with_audit", {
        p_pledge_id: input.pledgeId,
        p_animal_id: input.animalId,
        p_actor_user_id: input.actorUserId,
        p_note: input.note ?? null,
      });
      if (error) throw error;
      return { id: data as string };
    },

    async endAssignment(input) {
      const { error } = await client.rpc("end_sponsorship_assignment_with_audit", {
        p_assignment_id: input.assignmentId,
        p_actor_user_id: input.actorUserId,
        p_reason: input.reason,
        p_note: input.note ?? null,
      });
      if (error) throw error;
    },
  };
}
