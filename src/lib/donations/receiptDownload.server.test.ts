import { expect, test } from "bun:test";

import type { SupabaseClient } from "@supabase/supabase-js";

import { createReceiptDownloadLink, ReceiptNotDownloadableError } from "./receiptDownload.server";
import { ReceiptStorageUnavailableError } from "./receiptStorage";

function fakeClient(options: {
  receipt: { id: string; receipt_no: string; status: string; pdf_url: string | null } | null;
  signed?: { signedUrl: string } | null;
  signError?: unknown;
}) {
  const signedCalls: Array<{ path: string; expires: number }> = [];
  const client = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: options.receipt, error: null }),
        }),
      }),
    }),
    storage: {
      from: () => ({
        createSignedUrl: async (path: string, expires: number) => {
          signedCalls.push({ path, expires });
          return { data: options.signed ?? null, error: options.signError ?? null };
        },
      }),
    },
  } as unknown as SupabaseClient;
  return { client, signedCalls };
}

test("issues a five minute signed link for an issued receipt", async () => {
  const { client, signedCalls } = fakeClient({
    receipt: {
      id: "11111111-1111-4111-8111-111111111111",
      receipt_no: "HKSCDA-2026-000001",
      status: "issued",
      pdf_url: "2026/HKSCDA-2026-000001.pdf",
    },
    signed: { signedUrl: "https://example.test/signed" },
  });

  await expect(
    createReceiptDownloadLink(client, "11111111-1111-4111-8111-111111111111"),
  ).resolves.toEqual({
    url: "https://example.test/signed",
    fileName: "HKSCDA-2026-000001.pdf",
    expiresInSeconds: 300,
  });
  expect(signedCalls).toEqual([{ path: "2026/HKSCDA-2026-000001.pdf", expires: 300 }]);
});

test("refuses a voided receipt and a receipt without a PDF", async () => {
  for (const receipt of [
    {
      id: "11111111-1111-4111-8111-111111111111",
      receipt_no: "HKSCDA-2026-000002",
      status: "void",
      pdf_url: "2026/HKSCDA-2026-000002.pdf",
    },
    {
      id: "11111111-1111-4111-8111-111111111111",
      receipt_no: "HKSCDA-2026-000003",
      status: "issued",
      pdf_url: null,
    },
    null,
  ]) {
    const { client } = fakeClient({ receipt });
    await expect(
      createReceiptDownloadLink(client, "11111111-1111-4111-8111-111111111111"),
    ).rejects.toBeInstanceOf(ReceiptNotDownloadableError);
  }
});

test("names a missing bucket instead of failing generically", async () => {
  const { client } = fakeClient({
    receipt: {
      id: "11111111-1111-4111-8111-111111111111",
      receipt_no: "HKSCDA-2026-000004",
      status: "issued",
      pdf_url: "2026/HKSCDA-2026-000004.pdf",
    },
    signError: { message: "Bucket not found", code: "NoSuchBucket" },
  });

  await expect(
    createReceiptDownloadLink(client, "11111111-1111-4111-8111-111111111111"),
  ).rejects.toBeInstanceOf(ReceiptStorageUnavailableError);
});
