import { describe, expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";

import { createSupabaseCrmRepository } from "./repository.server";

const supporterId = "11111111-2222-4333-8444-555555555555";
const pledgeId = "44444444-5555-4333-8444-666666666666";

function supporterRow(overrides: Record<string, unknown> = {}) {
  return {
    id: supporterId,
    name: "陳小姐",
    email: "chan@example.com",
    phone: "91234567",
    language: "zh-HK",
    tags: [],
    source: "donation_form",
    deleted_at: null,
    created_at: "2026-06-01T00:00:00.000Z",
    updated_at: "2026-06-01T00:00:00.000Z",
    edit_version: 4,
    ...overrides,
  };
}

type FakeState = {
  supporterRows: Record<string, unknown>[];
  roleRows: Record<string, unknown>[];
  donationRows: Record<string, unknown>[];
  paymentRows: Record<string, unknown>[];
  receiptRows: Record<string, unknown>[];
  consentRows: Record<string, unknown>[];
  messageRows: Record<string, unknown>[];
  pledgeRows: Record<string, unknown>[];
  auditRows: Record<string, unknown>[];
  /** Simulate donation_delivery_job being absent from the database. */
  deliveryEmbedFails: boolean;
  /** The length of every `.in()` list sent, to check the request URL stays bounded. */
  inListSizes: number[];
};

/** PostgREST's max_rows: no single response carries more rows than this. */
const MAX_ROWS = 1000;

class FakeQuery {
  private filters: Array<{ column: string; value: unknown; mode: "eq" | "in" }> = [];

  constructor(
    private readonly state: FakeState,
    private readonly table: string,
  ) {}

  private selected = "";

  select(columns: string) {
    this.selected = columns;
    return this;
  }

  /** True when this query asked PostgREST to embed the delivery-job relation. */
  private embedsDeliveryJob() {
    return this.selected.includes("donation_delivery_job");
  }

  eq(column: string, value: unknown) {
    this.filters.push({ column, value, mode: "eq" });
    return this;
  }

  in(column: string, values: unknown[]) {
    this.state.inListSizes.push(values.length);
    this.filters.push({ column, value: values, mode: "in" });
    return this;
  }

  order() {
    return this;
  }

  private rowsForTable(): Record<string, unknown>[] {
    switch (this.table) {
      case "supporter":
        return this.state.supporterRows;
      case "supporter_role":
        return this.state.roleRows;
      case "donation":
        return this.state.donationRows;
      case "payment":
        return this.state.paymentRows;
      case "receipt":
        return this.state.receiptRows;
      case "consent":
        return this.state.consentRows;
      case "message":
      case "message_delivery_status":
        return this.state.messageRows;
      case "sponsorship_pledge":
        return this.state.pledgeRows;
      case "audit_log":
        return this.state.auditRows;
      default:
        return [];
    }
  }

  private filteredRows() {
    return this.rowsForTable().filter((row) =>
      this.filters.every((filter) =>
        filter.mode === "in"
          ? (filter.value as unknown[]).includes(row[filter.column])
          : row[filter.column] === filter.value,
      ),
    );
  }

  async maybeSingle() {
    const rows = this.filteredRows();
    return { data: rows[0] ?? null, error: null };
  }

  private result(from: number, to: number) {
    // Simulates PostgREST rejecting an embed whose relation does not exist,
    // while the same table reads fine without it.
    return this.state.deliveryEmbedFails && this.embedsDeliveryJob()
      ? {
          data: null,
          error: {
            code: "PGRST200",
            message: "Could not find a relationship between 'donation' and 'donation_delivery_job'",
          },
        }
      : { data: this.filteredRows().slice(from, Math.min(to + 1, from + MAX_ROWS)), error: null };
  }

  async range(from: number, to: number) {
    return this.result(from, to);
  }

  then<T1 = unknown, T2 = never>(
    onfulfilled?: ((value: unknown) => T1 | PromiseLike<T1>) | null,
    onrejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
  ) {
    return Promise.resolve(this.result(0, Number.MAX_SAFE_INTEGER)).then(onfulfilled, onrejected);
  }
}

function createFakeClient(overrides: Partial<FakeState> = {}) {
  const state: FakeState = {
    supporterRows: [supporterRow()],
    roleRows: [],
    donationRows: [],
    paymentRows: [],
    receiptRows: [],
    consentRows: [],
    messageRows: [],
    pledgeRows: [],
    auditRows: [],
    deliveryEmbedFails: false,
    inListSizes: [],
    ...overrides,
  };

  const client = {
    async rpc(name: string) {
      if (name !== "crm_supporter_summary") throw new Error("Unexpected RPC");
      return {
        data: {
          id: supporterId,
          name: "Fixture",
          email: "fixture@example.invalid",
          phone: null,
          language: "en",
          tags: [],
          roles: [],
          deletedAt: null,
          lastGiftAt: null,
          lastGiftAmountCents: null,
          lifetimeAmountCents: 0,
          donationCount: 0,
          receiptNeeded: false,
          emailConsent: null,
          whatsappConsent: null,
        },
        error: null,
      };
    },
    from(table: string) {
      return new FakeQuery(state, table);
    },
  };

  return { client: client as unknown as SupabaseClient, state };
}

describe("getSupporterDetail", () => {
  test("returns null when the supporter does not exist", async () => {
    const { client } = createFakeClient({ supporterRows: [] });
    const repo = createSupabaseCrmRepository(client);

    expect(await repo.getSupporterDetail(supporterId)).toBeNull();
  });

  test("BUG-58: reads donations, payments and audit history past 1,000 rows, newest first, with bounded id lists", async () => {
    const pad = (n: number) => String(n).padStart(4, "0");
    const donationRows = Array.from({ length: 1200 }, (_, index) => ({
      id: `22222222-3333-4333-8444-55555555${pad(index)}`,
      supporter_id: supporterId,
      amount_cents: 10000,
      currency: "HKD",
      purpose: "general",
      status: "succeeded",
      method: "fps",
      receipt_requested: false,
      created_at: new Date(Date.UTC(2026, 0, 1) + index * 60_000).toISOString(),
    })).reverse();
    // Insertion order is oldest first, so a correct read has to restore newest first.
    const paymentRows = [...donationRows].reverse().map((donation, index) => ({
      id: `payment-${pad(index)}`,
      donation_id: donation.id,
      provider: "fps",
      provider_ref: null,
      amount_cents: 10000,
      status: "succeeded",
      received_at: null,
      bank_reference: null,
      created_at: donation.created_at,
    }));
    const auditRows = Array.from({ length: 2500 }, (_, index) => ({
      id: `audit-${pad(index)}`,
      actor_user_id: "actor-1",
      action: "supporter.update",
      entity: "supporter",
      entity_id: supporterId,
      timestamp: new Date(Date.UTC(2026, 9, 1) - index * 60_000).toISOString(),
      detail: {},
    }));
    const { client, state } = createFakeClient({ donationRows, paymentRows, auditRows });

    const detail = await createSupabaseCrmRepository(client).getSupporterDetail(supporterId);

    expect(detail?.donations).toHaveLength(1200);
    expect(detail?.payments).toHaveLength(1200);
    expect(detail?.auditLogs).toHaveLength(2500);
    expect(detail?.auditLogs.at(-1)?.id).toBe("audit-2499");
    const paymentTimes = detail?.payments.map((row) => row.createdAt) ?? [];
    expect(paymentTimes).toEqual([...paymentTimes].sort().reverse());
    expect(Math.max(...state.inListSizes)).toBeLessThanOrEqual(100);
  });

  test("reads receipts, consents and messages past 1,000 rows instead of stopping at max_rows", async () => {
    const pad = (n: number) => String(n).padStart(4, "0");
    const at = (index: number) => new Date(Date.UTC(2026, 9, 1) - index * 60_000).toISOString();
    const receiptRows = Array.from({ length: 1500 }, (_, index) => ({
      id: `receipt-${pad(index)}`,
      supporter_id: supporterId,
      receipt_no: `R-${pad(index)}`,
      donation_ids: [],
      total_amount_cents: 10000,
      issued_at: at(index),
      status: "issued",
      pdf_url: null,
    }));
    const consentRows = Array.from({ length: 1200 }, (_, index) => ({
      id: `consent-${pad(index)}`,
      supporter_id: supporterId,
      channel: "email",
      status: "granted",
      source: "donation_form",
      timestamp: at(index),
    }));
    const messageRows = Array.from({ length: 2100 }, (_, index) => ({
      id: `message-${pad(index)}`,
      supporter_id: supporterId,
      channel: "email",
      status: "sent",
      payload: {},
      sent_at: at(index),
      created_at: at(index),
    }));
    const { client } = createFakeClient({ receiptRows, consentRows, messageRows });

    const detail = await createSupabaseCrmRepository(client).getSupporterDetail(supporterId);

    expect(detail?.receipts).toHaveLength(1500);
    expect(detail?.receipts.at(-1)?.id).toBe("receipt-1499");
    expect(detail?.consents).toHaveLength(1200);
    expect(detail?.messages).toHaveLength(2100);
    expect(detail?.messages.at(-1)?.id).toBe("message-2099");
  });

  test("includes the current edit version from the supporter row", async () => {
    const { client } = createFakeClient();
    const repo = createSupabaseCrmRepository(client);
    expect((await repo.getSupporterDetail(supporterId))?.editVersion).toBe(4);
  });

  test("includes donation-entity audit rows in the timeline (existing behavior)", async () => {
    const donationId = "22222222-3333-4333-8444-555555555555";
    const { client } = createFakeClient({
      donationRows: [
        {
          id: donationId,
          supporter_id: supporterId,
          amount_cents: 10000,
          currency: "HKD",
          purpose: "general",
          status: "succeeded",
          method: "fps",
          receipt_requested: false,
          created_at: "2026-06-15T00:00:00.000Z",
        },
      ],
      auditRows: [
        {
          id: "audit-donation-1",
          actor_user_id: "actor-1",
          action: "donation.mark_received",
          entity: "donation",
          entity_id: donationId,
          timestamp: "2026-06-15T00:00:00.000Z",
          detail: {},
        },
      ],
    });
    const repo = createSupabaseCrmRepository(client);

    const detail = await repo.getSupporterDetail(supporterId);
    expect(detail?.auditLogs.some((row) => row.entityId === donationId)).toBe(true);
  });

  test("includes the supporter's sponsorship_pledge audit rows in the timeline", async () => {
    const { client } = createFakeClient({
      pledgeRows: [{ id: pledgeId, supporter_id: supporterId }],
      auditRows: [
        {
          id: "audit-pledge-1",
          actor_user_id: "actor-1",
          action: "sponsorship_pledge.cancelled",
          entity: "sponsorship_pledge",
          entity_id: pledgeId,
          timestamp: "2026-07-02T00:00:00.000Z",
          detail: {},
        },
      ],
    });
    const repo = createSupabaseCrmRepository(client);

    const detail = await repo.getSupporterDetail(supporterId);
    expect(detail?.auditLogs.some((row) => row.entityId === pledgeId)).toBe(true);
  });

  test("does not include audit rows for a pledge belonging to a different supporter", async () => {
    const otherPledgeId = "77777777-8888-4333-8444-999999999999";
    const { client } = createFakeClient({
      pledgeRows: [{ id: pledgeId, supporter_id: supporterId }],
      auditRows: [
        {
          id: "audit-pledge-other",
          actor_user_id: "actor-1",
          action: "sponsorship_pledge.cancelled",
          entity: "sponsorship_pledge",
          entity_id: otherPledgeId,
          timestamp: "2026-07-02T00:00:00.000Z",
          detail: {},
        },
      ],
    });
    const repo = createSupabaseCrmRepository(client);

    const detail = await repo.getSupporterDetail(supporterId);
    expect(detail?.auditLogs.some((row) => row.entityId === otherPledgeId)).toBe(false);
  });
});

describe("recordManualGift", () => {
  const command = {
    requestId: "22222222-3333-4444-8555-666666666666",
    actorUserId: "11111111-2222-4333-8444-555555555555",
    input: {
      supporterId,
      amountCents: 20000,
      currency: "HKD" as const,
      purpose: "general" as const,
      method: "manual" as const,
      paymentStatus: "succeeded" as const,
      bankReference: "LOCAL-FIXTURE",
      receiptRequested: true,
    },
  };
  test("uses one atomic RPC and preserves stable replay result", async () => {
    const result = {
      donationId: "donation-1",
      paymentId: "payment-1",
      deliveryJobId: "job-1",
      replayed: true,
    };
    const calls: unknown[] = [];
    const client = {
      rpc: async (name: string, args: unknown) => {
        calls.push({ name, args });
        return { data: result, error: null };
      },
      from: () => {
        throw new Error("Non-atomic table call");
      },
    } as unknown as SupabaseClient;
    expect(await createSupabaseCrmRepository(client).recordManualGift(command)).toEqual(result);
    expect(calls).toEqual([
      {
        name: "record_manual_gift_with_audit",
        args: {
          p_request_id: command.requestId,
          p_actor_user_id: command.actorUserId,
          p_input: command.input,
        },
      },
    ]);
  });
  test("duplicate manual bank reference is a permanent 409 while other unique errors remain failures", async () => {
    for (const constraint of ["payment_manual_bank_reference_unique", "unrelated_unique"]) {
      const failure = {
        code: "23505",
        message: `duplicate key value violates unique constraint "${constraint}"`,
      };
      const client = {
        rpc: async () => ({ data: null, error: failure }),
      } as unknown as SupabaseClient;
      try {
        await createSupabaseCrmRepository(client).recordManualGift(command);
        throw new Error("Expected rejection");
      } catch (error) {
        if (constraint === "payment_manual_bank_reference_unique") {
          expect(error).toBeInstanceOf(Response);
          expect((error as Response).status).toBe(409);
        } else expect(error).toBe(failure);
      }
    }
  });
  test("payload conflicts become HTTP 409 while other database failures remain failures", async () => {
    const client = {
      rpc: async () => ({
        data: null,
        error: { message: "manual_gift_payload_conflict", code: "23505" },
      }),
    } as unknown as SupabaseClient;
    try {
      await createSupabaseCrmRepository(client).recordManualGift(command);
      throw new Error("Expected conflict");
    } catch (error) {
      expect(error).toBeInstanceOf(Response);
      expect((error as Response).status).toBe(409);
    }
  });
});

test("supporter detail retains a persisted delivery job for retry after page refresh", async () => {
  const { client } = createFakeClient({
    donationRows: [
      {
        id: "donation-1",
        supporter_id: supporterId,
        amount_cents: 10000,
        currency: "HKD",
        purpose: "general",
        custom_purpose: null,
        status: "succeeded",
        method: "manual",
        receipt_requested: true,
        created_at: "2026-09-05T00:00:00Z",
        donation_delivery_job: { id: "job-1", status: "attention_required" },
      },
    ],
  });
  const detail = await createSupabaseCrmRepository(client).getSupporterDetail(supporterId);
  expect(detail?.donations[0].deliveryJob).toEqual({ id: "job-1", status: "attention_required" });
});

describe("supporter detail resilience", () => {
  const donationId = "22222222-3333-4333-8444-555555555555";
  const donationRow = {
    id: donationId,
    supporter_id: supporterId,
    amount_cents: 12345,
    currency: "HKD",
    purpose: "general",
    status: "succeeded",
    method: "fps",
    receipt_requested: true,
    created_at: "2026-06-15T00:00:00.000Z",
  };

  test("keeps the supporter record when the delivery-job relation is missing", async () => {
    // donation_delivery_job is created by migration 20260905155357, which the
    // repository's recorded production preflight shows as applied:false. With
    // the table absent PostgREST rejects the embed, and that rejection used to
    // propagate as the donation query's error -- so a missing *extension* took
    // the entire supporter master record down with it.
    const { client } = createFakeClient({
      donationRows: [donationRow],
      deliveryEmbedFails: true,
    });
    const repo = createSupabaseCrmRepository(client);

    const detail = await repo.getSupporterDetail(supporterId);

    expect(detail).not.toBeNull();
    expect(detail?.donations).toHaveLength(1);
    expect(detail?.donations[0]?.id).toBe(donationId);
    // The extension is reported as absent, not as a delivery job that exists
    // and happens to be in some default state.
    expect(detail?.donations[0]?.deliveryJob ?? null).toBeNull();
    // Dollars and cents survive the fallback path unchanged.
    expect(detail?.donations[0]?.amountCents).toBe(12345);
  });

  test("still reports a genuine donation-read failure", async () => {
    // The fallback must not become a blanket catch: if the donation table
    // itself cannot be read, that is a real failure and must reach the caller
    // rather than being presented as an empty donation history.
    const { client } = createFakeClient({ donationRows: [donationRow] });
    const broken = {
      ...(client as unknown as Record<string, unknown>),
      from(table: string) {
        if (table !== "donation") {
          return (client as unknown as { from: (t: string) => unknown }).from(table);
        }
        const failing = {
          select: () => failing,
          eq: () => failing,
          in: () => failing,
          order: () => failing,
          // The donation read is paged with .range() since BUG-58.
          range: () => failing,
          then: (onfulfilled: (value: unknown) => unknown) =>
            Promise.resolve({
              data: null,
              error: { code: "42501", message: "permission denied for table donation" },
            }).then(onfulfilled),
        };
        return failing;
      },
    } as unknown as SupabaseClient;
    const repo = createSupabaseCrmRepository(broken);

    await expect(repo.getSupporterDetail(supporterId)).rejects.toMatchObject({
      message: "permission denied for table donation",
    });
  });
});

describe("atomic CRM repository mutations", () => {
  test("supporter mutation is one RPC and propagates a transaction failure", async () => {
    const calls: Array<{ name: string; args: unknown }> = [];
    const client = {
      rpc: async (name: string, args: unknown) => {
        calls.push({ name, args });
        return { data: null, error: new Error("audit unavailable") };
      },
    } as unknown as SupabaseClient;
    const repo = createSupabaseCrmRepository(client);
    await expect(
      repo.mutateSupporterWithAudit!({
        operation: "update",
        supporterId,
        update: { name: "Ada" },
        expectedVersion: 4,
        roles: ["donor"],
        audit: {
          actor_user_id: null,
          action: "supporter.update",
          entity: "supporter",
          entity_id: supporterId,
          detail: { name: "Ada" },
        },
      }),
    ).rejects.toThrow("audit unavailable");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.name).toBe("mutate_crm_supporter_if_version_with_audit");
    expect(calls[0]?.args).toMatchObject({ p_expected_version: 4 });
    expect(calls[0]?.args).not.toHaveProperty("p_operation");
  });
});
