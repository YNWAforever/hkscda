import type { SupabaseClient } from "@supabase/supabase-js";

import { classifySoepayOrder, createSoepayClient, type SoepayOrder } from "./soepay-client.server";
import { deliverDonationPayment } from "./deliveryJobs.server";
import {
  failProviderPayment,
  reconcileProviderPayment,
  type ReconcileProviderArgs,
} from "./reconcile.server";
import { safeSoepayOrderPayload, soepayEventId } from "./soepay-webhook.server";

type SoepayPayment = {
  id: string;
  provider_ref: string | null;
  amount_cents: number;
  status: "pending" | "succeeded";
};

type SoepayStatusClient = Pick<ReturnType<typeof createSoepayClient>, "getOrder">;

type RefreshDependencies = {
  donationId: string;
  client: SupabaseClient;
  createClient?: () => SoepayStatusClient;
  reconcile?: (args: ReconcileProviderArgs) => Promise<unknown>;
  fail?: (args: ReconcileProviderArgs) => Promise<unknown>;
  recoverSideEffects?: (client: SupabaseClient, paymentId: string) => Promise<unknown>;
};

export async function refreshPendingSoepayDonation({
  donationId,
  client,
  createClient = () => createSoepayClient(),
  reconcile = reconcileProviderPayment,
  fail = failProviderPayment,
  recoverSideEffects = deliverDonationPayment,
}: RefreshDependencies) {
  const { data, error } = await client
    .from("payment")
    .select("id,provider_ref,amount_cents,status")
    .eq("donation_id", donationId)
    .eq("provider", "soepay")
    .in("status", ["pending", "succeeded"])
    .maybeSingle<SoepayPayment>();
  if (error) throw error;
  if (!data) return { kind: "not_applicable" as const };

  if (data.status === "succeeded") {
    await recoverSideEffects(client, data.id);
    return { kind: "recovered" as const };
  }

  if (!data.provider_ref) return { kind: "not_applicable" as const };

  let order: SoepayOrder;
  try {
    order = await createClient().getOrder(data.provider_ref);
  } catch {
    return { kind: "pending" as const, providerStatus: "unavailable" as const };
  }

  if (order.id !== data.provider_ref) {
    return { kind: "pending" as const, providerStatus: "details_mismatch" as const };
  }

  const outcome = classifySoepayOrder(order);
  const providerEventId = `refresh:${soepayEventId(order)}`;
  const eventType = `order.${order.status ? order.status.toLowerCase() : outcome}`;
  const payload = { source: "status_refresh", ...safeSoepayOrderPayload(order) };
  if (outcome === "failed") {
    const result = await fail({
      client,
      provider: "soepay",
      providerRef: data.provider_ref,
      providerEventId,
      eventType,
      payload,
    });
    return { kind: "failed" as const, result };
  }
  if (outcome !== "paid") {
    return {
      kind: "pending" as const,
      providerStatus: order.status.toLowerCase() || outcome,
    };
  }
  if (
    order.totalCents === null ||
    order.totalCents !== data.amount_cents ||
    order.currency !== "HKD"
  ) {
    return { kind: "pending" as const, providerStatus: "details_mismatch" as const };
  }

  const result = await reconcile({
    client,
    provider: "soepay",
    providerRef: data.provider_ref,
    providerEventId,
    eventType,
    payload,
    providerSettlement: { amountCents: order.totalCents, currency: order.currency },
  });
  return { kind: "reconciled" as const, result };
}
