import type { SupabaseClient } from "@supabase/supabase-js";

import { issueManualDonationSideEffects } from "../donations/reconcile.server";
import { loadSupporterAdoptionContext } from "./adoptionContext.server";
import { loadSupporterVolunteerContext } from "../volunteers/repository.server";

import { createCrmReadModel } from "./readModel.server";
import { assembleSupporterTimeline } from "./timeline";
import type { CrmRepository, SupporterUpdatePayload } from "./service";
import type {
  AuditHistoryRow,
  ConsentHistoryRow,
  DonationHistoryRow,
  MessageHistoryRow,
  PaymentHistoryRow,
  ReceiptHistoryRow,
  SupporterDetail,
  SupporterSummary,
} from "./types";

type SupporterRow = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  language: "zh-HK" | "en";
  tags: string[];
  source: string;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  edit_version: number;
};

type ConsentRow = {
  id: string;
  supporter_id: string;
  channel: "email" | "whatsapp";
  status: "opt_in" | "opt_out";
  source: string;
  timestamp: string;
};

type DonationRow = {
  donation_delivery_job?: {
    id: string;
    status: NonNullable<DonationHistoryRow["deliveryJob"]>["status"];
  } | null;
  id: string;
  supporter_id: string;
  amount_cents: number;
  refunded_cents?: number;
  currency: "HKD";
  purpose: "general" | "medical" | "sponsor";
  custom_purpose: string | null;
  status: "pending" | "succeeded" | "failed" | "refunded";
  method: "stripe" | "paypal" | "fps" | "payme" | "manual";
  receipt_requested: boolean;
  created_at: string;
};

type PaymentRow = {
  id: string;
  donation_id: string;
  provider: "stripe" | "paypal" | "fps" | "payme" | "manual";
  provider_ref: string | null;
  amount_cents: number;
  refunded_cents?: number;
  status: "pending" | "succeeded" | "failed" | "refunded";
  received_at: string | null;
  bank_reference: string | null;
  created_at: string;
};

type ReceiptRow = {
  id: string;
  supporter_id: string;
  receipt_no: string;
  donation_ids: string[];
  total_amount_cents: number;
  issued_at: string;
  status: "issued" | "void";
  pdf_url: string | null;
};

type MessageRow = {
  id: string;
  supporter_id: string;
  channel: "email" | "whatsapp";
  status: "queued" | "sent" | "delivered" | "failed";
  payload: Record<string, unknown>;
  sent_at: string | null;
  created_at: string;
};

type AuditRow = {
  id: string;
  actor_user_id: string | null;
  action: string;
  entity: string;
  entity_id: string;
  timestamp: string;
  detail: Record<string, unknown>;
};

function mapConsent(row: ConsentRow): ConsentHistoryRow {
  return {
    id: row.id,
    supporterId: row.supporter_id,
    channel: row.channel,
    status: row.status,
    source: row.source,
    timestamp: row.timestamp,
  };
}

function mapDonation(row: DonationRow): DonationHistoryRow {
  return {
    id: row.id,
    amountCents: row.amount_cents,
    refundedCents: row.status === "refunded" ? row.amount_cents : (row.refunded_cents ?? 0),
    currency: row.currency,
    purpose: row.purpose,
    customPurpose: row.custom_purpose,
    deliveryJob: row.donation_delivery_job ?? null,
    status: row.status,
    method: row.method,
    receiptRequested: row.receipt_requested,
    createdAt: row.created_at,
  };
}

function mapPayment(row: PaymentRow): PaymentHistoryRow {
  return {
    id: row.id,
    donationId: row.donation_id,
    provider: row.provider,
    providerRef: row.provider_ref,
    amountCents: row.amount_cents,
    refundedCents: row.status === "refunded" ? row.amount_cents : (row.refunded_cents ?? 0),
    status: row.status,
    receivedAt: row.received_at,
    bankReference: row.bank_reference,
    createdAt: row.created_at,
  };
}

function mapReceipt(row: ReceiptRow): ReceiptHistoryRow {
  return {
    id: row.id,
    receiptNo: row.receipt_no,
    donationIds: row.donation_ids,
    totalAmountCents: row.total_amount_cents,
    issuedAt: row.issued_at,
    status: row.status,
    pdfUrl: row.pdf_url,
  };
}

function mapMessage(row: MessageRow): MessageHistoryRow {
  return {
    id: row.id,
    channel: row.channel,
    status: row.status,
    payload: row.payload,
    sentAt: row.sent_at,
    createdAt: row.created_at,
  };
}

function mapAudit(row: AuditRow): AuditHistoryRow {
  return {
    id: row.id,
    actorUserId: row.actor_user_id,
    action: row.action,
    entity: row.entity,
    entityId: row.entity_id,
    timestamp: row.timestamp,
    detail: row.detail,
  };
}

/**
 * Reads a supporter's donations, treating the delivery-job embed as optional.
 *
 * `donation_delivery_job` is created by migration 20260905155357, which the
 * repository's own recorded production preflight shows as `applied:false`. When
 * the table is absent PostgREST rejects the embed, and because that rejection
 * arrived as the donation query's error it took the entire supporter detail
 * page down with it -- the master record vanished because an extension was
 * missing.
 *
 * Delivery status is an extension of a donation, not part of it. If the embed
 * fails, the same query is retried without it so the donation history still
 * loads with `deliveryJob: null`. A donation read that fails for its own reasons
 * still propagates: the retry only succeeds when the embed was the problem, so
 * this is not a blanket catch.
 */
async function loadDonationsWithOptionalDelivery(client: SupabaseClient, supporterId: string) {
  const donations = (select: string) =>
    readAllPages<DonationRow>(() =>
      client
        .from("donation")
        .select(select)
        .eq("supporter_id", supporterId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false }),
    );
  const withDelivery = await donations("*,donation_delivery_job(id,status)");
  if (!withDelivery.error) return withDelivery;

  const withoutDelivery = await donations("*");
  // Still failing without the embed -- the donation read itself is at fault, so
  // report the original error rather than masking it as a missing extension.
  if (withoutDelivery.error) return withDelivery;
  return withoutDelivery;
}

/** PostgREST's max_rows: a single response never carries more rows than this. */
const READ_PAGE_SIZE = 1000;
/** Ids per `.in()` filter, so the request URL stays bounded (~37 bytes per uuid). */
const IN_LIST_CHUNK_SIZE = 100;

type PagedResult<Row> = { data: Row[]; error: null } | { data: null; error: unknown };
type RangeQuery<Row> = {
  range(from: number, to: number): PromiseLike<{ data: Row[] | null; error: unknown }>;
};

/**
 * Reads every row of an ordered query a page at a time with `.range()`, the way
 * readCountedRange does for payments. An unranged read stops silently at max_rows,
 * which dropped a long-running supporter's oldest history (BUG-58).
 */
async function readAllPages<Row>(buildQuery: () => unknown): Promise<PagedResult<Row>> {
  const rows: Row[] = [];
  for (let from = 0; ; from += READ_PAGE_SIZE) {
    const { data, error } = await (buildQuery() as RangeQuery<Row>).range(
      from,
      from + READ_PAGE_SIZE - 1,
    );
    if (error) return { data: null, error };
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < READ_PAGE_SIZE) return { data: rows, error: null };
  }
}

/**
 * Pages an `.in()` read over bounded chunks of ids, then restores the newest-first
 * order the single query had.
 */
async function readAllPagesIn<Row extends { id: string }>(
  ids: string[],
  buildQuery: (chunk: string[]) => unknown,
  newestFirstBy: (row: Row) => string,
): Promise<PagedResult<Row>> {
  const chunks: string[][] = [];
  for (let index = 0; index < ids.length; index += IN_LIST_CHUNK_SIZE) {
    chunks.push(ids.slice(index, index + IN_LIST_CHUNK_SIZE));
  }
  const results = await Promise.all(
    chunks.map((chunk) => readAllPages<Row>(() => buildQuery(chunk))),
  );
  const rows: Row[] = [];
  for (const result of results) {
    if (result.error) return result;
    rows.push(...(result.data ?? []));
  }
  if (chunks.length > 1) {
    // Same order as the query: time descending, then id descending.
    rows.sort(
      (a, b) =>
        Date.parse(newestFirstBy(b)) - Date.parse(newestFirstBy(a)) ||
        (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
    );
  }
  return { data: rows, error: null };
}

function toSupporterUpdatePayload(update: SupporterUpdatePayload) {
  const payload: Record<string, string | string[] | null> = {};
  if (update.name !== undefined) payload.name = update.name;
  if (update.phone !== undefined) payload.phone = update.phone;
  if (update.language !== undefined) payload.language = update.language;
  if (update.tags !== undefined) payload.tags = update.tags;
  if (update.deletedAt !== undefined) payload.deleted_at = update.deletedAt;
  return payload;
}

export function createSupabaseCrmRepository(client: SupabaseClient): CrmRepository {
  const readModel = createCrmReadModel(client);
  return {
    listSupporters: readModel.list,

    async getSupporterDetail(id) {
      const { data: supporterRow, error: supporterError } = await client
        .from("supporter")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (supporterError) throw supporterError;
      if (!supporterRow) return null;

      const summary = await readModel.summary(id);
      if (!summary) return null;
      const [donationResult, pledgeResult] = await Promise.all([
        loadDonationsWithOptionalDelivery(client, id),
        readAllPages<{ id: string }>(() =>
          client.from("sponsorship_pledge").select("id").eq("supporter_id", id).order("id"),
        ),
      ]);
      if (donationResult.error) throw donationResult.error;
      if (pledgeResult.error) throw pledgeResult.error;
      const donationRows = donationResult.data ?? [];
      const donationIds = donationRows.map((row) => row.id);
      const pledgeIds = (pledgeResult.data ?? []).map((row) => row.id);

      const [paymentsResult, receiptsResult, consentsResult, messagesResult, auditResult] =
        await Promise.all([
          readAllPagesIn<PaymentRow>(
            donationIds,
            (chunk) =>
              client
                .from("payment")
                .select(
                  "id,donation_id,provider,provider_ref,amount_cents,refunded_cents,status,received_at,bank_reference,created_at",
                )
                .in("donation_id", chunk)
                .order("created_at", { ascending: false })
                .order("id", { ascending: false }),
            (row) => row.created_at,
          ),
          // Receipts, consents and messages are paged like the rest of the history: an
          // unranged read stopped silently at max_rows (1,000) and hid the oldest rows.
          // The id tie-breaker keeps `.range()` pages stable when timestamps collide.
          readAllPages<ReceiptRow>(() =>
            client
              .from("receipt")
              .select("*")
              .eq("supporter_id", id)
              .order("issued_at", { ascending: false })
              .order("id", { ascending: false }),
          ),
          readAllPages<ConsentRow>(() =>
            client
              .from("consent")
              .select("id,supporter_id,channel,status,source,timestamp")
              .eq("supporter_id", id)
              .order("timestamp", { ascending: false })
              .order("id", { ascending: false }),
          ),
          readAllPages<MessageRow>(() =>
            client
              .from("message_delivery_status")
              .select("id,supporter_id,channel,status,payload,sent_at,created_at")
              .eq("supporter_id", id)
              .order("created_at", { ascending: false })
              .order("id", { ascending: false }),
          ),
          readAllPagesIn<AuditRow>(
            [id, ...donationIds, ...pledgeIds],
            (chunk) =>
              client
                .from("audit_log")
                .select("id,actor_user_id,action,entity,entity_id,timestamp,detail")
                .in("entity_id", chunk)
                .order("timestamp", { ascending: false })
                .order("id", { ascending: false }),
            (row) => row.timestamp,
          ),
        ]);

      if (paymentsResult.error) throw paymentsResult.error;
      if (receiptsResult.error) throw receiptsResult.error;
      if (consentsResult.error) throw consentsResult.error;
      if (messagesResult.error) throw messagesResult.error;
      if (auditResult.error) throw auditResult.error;

      const donations = donationRows.map(mapDonation);
      const payments = (paymentsResult.data ?? []).map(mapPayment);
      const receipts = (receiptsResult.data ?? []).map(mapReceipt);
      const consents = (consentsResult.data ?? []).map(mapConsent);
      const messages = (messagesResult.data ?? []).map(mapMessage);
      const auditLogs = (auditResult.data ?? []).map(mapAudit);
      const adoption = await loadSupporterAdoptionContext(client, id);
      const volunteer = await loadSupporterVolunteerContext(client, id);

      return {
        ...summary,
        source: (supporterRow as SupporterRow).source,
        createdAt: (supporterRow as SupporterRow).created_at,
        updatedAt: (supporterRow as SupporterRow).updated_at,
        editVersion: Number((supporterRow as SupporterRow).edit_version),
        donations,
        payments,
        receipts,
        consents,
        messages,
        auditLogs,
        adoption,
        volunteer,
        timeline: assembleSupporterTimeline({
          donations,
          payments,
          receipts,
          consents,
          messages,
          auditLogs,
          adoption,
          volunteer,
        }),
      } satisfies SupporterDetail;
    },

    async mutateSupporterWithAudit(command) {
      const input =
        command.operation === "create"
          ? {
              name: command.supporter?.name,
              email: command.supporter?.email,
              phone: command.supporter?.phone ?? null,
              language: command.supporter?.language,
              tags: command.supporter?.tags,
              source: command.supporter?.source,
            }
          : toSupporterUpdatePayload(command.update ?? {});
      const versioned = command.operation === "update";
      if (versioned && !command.expectedVersion)
        throw new Error("Expected supporter version is required");
      const { data, error } = await client.rpc(
        versioned
          ? "mutate_crm_supporter_if_version_with_audit"
          : "mutate_crm_supporter_with_audit",
        {
          ...(versioned
            ? { p_expected_version: command.expectedVersion }
            : { p_operation: command.operation }),
          p_supporter_id: command.supporterId ?? null,
          p_input: input,
          p_roles: command.roles ?? null,
          p_actor_user_id: command.audit.actor_user_id,
          p_at: command.audit.timestamp ?? new Date().toISOString(),
          p_detail: command.audit.detail,
        },
      );
      if (error) throw error;
      if (command.operation === "create") return data as { id: string; email: string };
    },

    async appendConsentsWithAudit(command) {
      const { error } = await client.rpc("append_crm_consents_with_audit", {
        p_rows: command.rows,
        p_actor_user_id: command.audit.actor_user_id,
        p_supporter_id: command.audit.entity_id,
        p_at: command.audit.timestamp ?? new Date().toISOString(),
        p_detail: command.audit.detail,
      });
      if (error) throw error;
    },
    async upsertSupporter(input) {
      const { data, error } = await client
        .from("supporter")
        .upsert(
          {
            name: input.name,
            email: input.email,
            phone: input.phone ?? null,
            language: input.language,
            tags: input.tags,
            source: input.source,
            deleted_at: null,
          },
          { onConflict: "email" },
        )
        .select("*")
        .single();
      if (error) throw error;
      return { id: data.id as string, email: data.email as string };
    },

    async updateSupporter(id, input) {
      const payload = toSupporterUpdatePayload(input);
      const { error } = await client
        .from("supporter")
        .update(payload)
        .eq("id", id)
        .select("id")
        .single();
      if (error) throw error;
    },

    async ensureSupporterRole(input) {
      const { error } = await client.from("supporter_role").upsert({
        supporter_id: input.supporterId,
        role: input.role,
      });
      if (error) throw error;
    },

    async setSupporterRoles(input) {
      const { error } = await client.rpc("replace_supporter_roles_atomic", {
        p_supporter_id: input.supporterId,
        p_roles: input.roles,
      });
      if (error) throw error;
    },
    async insertConsentRows(rows) {
      if (rows.length === 0) return;
      // Replays/double-clicks must not append duplicate rows to the legal
      // consent ledger. consent_dedup_unique backs this; ignore exact dupes.
      const { error } = await client.from("consent").upsert(rows, {
        onConflict: "supporter_id,channel,status,source,timestamp",
        ignoreDuplicates: true,
      });
      if (error) throw error;
    },

    async recordManualGift(command) {
      const { data, error } = await client.rpc("record_manual_gift_with_audit", {
        p_request_id: command.requestId,
        p_actor_user_id: command.actorUserId,
        p_input: command.input,
      });
      if (error) {
        if (
          error.code === "23505" &&
          error.message.includes('"payment_manual_bank_reference_unique"')
        ) {
          throw Response.json(
            { error: "Bank reference has already been credited" },
            { status: 409 },
          );
        }
        if ((error as { message?: string }).message?.includes("manual_gift_payload_conflict")) {
          throw Response.json({ error: "requestId payload conflict" }, { status: 409 });
        }
        throw error;
      }
      return data as {
        donationId: string;
        paymentId: string;
        deliveryJobId: string | null;
        replayed: boolean;
      };
    },
    async completeManualDonationSideEffects(paymentId) {
      await issueManualDonationSideEffects(client, paymentId);
    },

    async insertManualDonation(records) {
      const { data: donation, error: donationError } = await client
        .from("donation")
        .insert(records.donation)
        .select("id")
        .single();
      if (donationError) throw donationError;

      const { data: payment, error: paymentError } = await client
        .from("payment")
        .insert(records.payment)
        .select("id")
        .single();
      if (paymentError) throw paymentError;

      const { error: auditError } = await client.from("audit_log").insert(records.audit);
      if (auditError) throw auditError;

      return { donationId: donation.id as string, paymentId: payment.id as string };
    },

    listSupportersForExport: readModel.exportSupporters,
    listDonationsForExport: readModel.exportDonations,

    async insertAuditLog(row) {
      const { error } = await client.from("audit_log").insert({
        actor_user_id: row.actor_user_id,
        action: row.action,
        entity: row.entity,
        entity_id: row.entity_id,
        timestamp: row.timestamp,
        detail: row.detail,
      });
      if (error) throw error;
    },
  };
}
