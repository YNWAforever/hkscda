import { expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";

import { createSupabaseWorkDeferralRepository } from "./workDeferral.server";

const ITEM = "11111111-1111-4111-8111-111111111111";
const ACTOR = "22222222-2222-4222-8222-222222222222";

function fakeClient(
  response: { data?: unknown; error?: { code?: string; message: string } | null },
  onCall: (name: string, args: Record<string, unknown>) => void,
) {
  const client = {
    async rpc(name: string, args: Record<string, unknown>) {
      onCall(name, args);
      return { data: response.data ?? null, error: response.error ?? null };
    },
  };
  return client as unknown as SupabaseClient;
}

test("the deferral repository maps set and restore commands to the audited RPC", async () => {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const client = fakeClient(
    {
      data: {
        itemId: ITEM,
        deferred: true,
        deferredUntil: "2026-12-24T09:00:00+08:00",
      },
    },
    (name, args) => calls.push({ name, args }),
  );
  const repository = createSupabaseWorkDeferralRepository(client);
  const result = await repository.set(ACTOR, {
    action: "defer",
    itemId: ITEM,
    until: "2026-12-24T09:00:00+08:00",
    reason: "Waiting for a reply",
  });
  expect(result).toEqual({
    itemId: ITEM,
    deferred: true,
    deferredUntil: "2026-12-24T09:00:00+08:00",
  });
  expect(calls[0]).toEqual({
    name: "set_admin_work_deferral",
    args: {
      p_actor: ACTOR,
      p_item: ITEM,
      p_until: "2026-12-24T09:00:00+08:00",
      p_reason: "Waiting for a reply",
    },
  });

  const restoreClient = fakeClient(
    { data: { itemId: ITEM, deferred: false, cleared: true } },
    (name, args) => calls.push({ name, args }),
  );
  await createSupabaseWorkDeferralRepository(restoreClient).set(ACTOR, {
    action: "restore",
    itemId: ITEM,
  });
  expect(calls[1]).toEqual({
    name: "set_admin_work_deferral",
    args: {
      p_actor: ACTOR,
      p_item: ITEM,
      p_until: null,
      p_reason: null,
    },
  });
});

test("the deferral repository rejects RPC errors and malformed payloads", async () => {
  const failing = fakeClient({ error: { code: "42501", message: "denied" } }, () => {});
  await expect(
    createSupabaseWorkDeferralRepository(failing).set(ACTOR, {
      action: "restore",
      itemId: ITEM,
    }),
  ).rejects.toMatchObject({ code: "42501" });

  const malformed = fakeClient({ data: { deferred: true } }, () => {});
  await expect(
    createSupabaseWorkDeferralRepository(malformed).set(ACTOR, {
      action: "restore",
      itemId: ITEM,
    }),
  ).rejects.toThrow();
});
