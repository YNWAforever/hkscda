import { expect, test } from "bun:test";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  createReceiptDownloadLink,
  ensureReceiptDownloadLink,
  ReceiptNotDownloadableError,
} from "./receiptDownload.server";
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
          maybeSingle: async () => ({
            data: options.receipt ? { ...options.receipt, donation_ids: ["don-1"] } : null,
            error: null,
          }),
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

test("re-issues the PDF for a receipt that was allocated before its file existed", async () => {
  const receipt = {
    id: "11111111-1111-4111-8111-111111111111",
    receipt_no: "HKSCDA-2026-000005",
    status: "issued",
    pdf_url: null as string | null,
  };
  const issued: string[] = [];
  const client = {
    from: (table: string) => ({
      select: () =>
        table === "receipt"
          ? {
              eq: () => ({
                maybeSingle: async () => ({
                  data:
                    receipt.pdf_url === null
                      ? { ...receipt, donation_ids: ["don-1"] }
                      : { ...receipt, donation_ids: ["don-1"] },
                  error: null,
                }),
              }),
            }
          : {},
    }),
    storage: {
      from: () => ({
        createSignedUrl: async (path: string, expires: number) => ({
          data: { signedUrl: `https://example.test/${path}?expires=${expires}` },
          error: null,
        }),
      }),
    },
  } as unknown as SupabaseClient;

  // The first lookup reports no PDF, so the issue dependency stores one.
  let lookups = 0;
  const link = await ensureReceiptDownloadLink(client, receipt.id, "actor-1", {
    issue: async () => {
      lookups += 1;
      receipt.pdf_url = "2026/HKSCDA-2026-000005.pdf";
      issued.push(receipt.receipt_no);
      return { receiptNo: receipt.receipt_no };
    },
  });

  expect(lookups).toBe(1);
  expect(issued).toEqual(["HKSCDA-2026-000005"]);
  expect(link.url).toContain("HKSCDA-2026-000005.pdf");
});

test("a voided receipt is refused without issuing a new receipt for its donation", async () => {
  // Another treasurer voided it after this page loaded; the donation is still eligible.
  const { client } = fakeClient({
    receipt: {
      id: "11111111-1111-4111-8111-111111111111",
      receipt_no: "HKSCDA-2026-000006",
      status: "void",
      pdf_url: null,
    },
  });
  const issued: string[] = [];

  await expect(
    ensureReceiptDownloadLink(client, "11111111-1111-4111-8111-111111111111", "actor-1", {
      issue: async (_client, donationId) => {
        issued.push(donationId);
        return { receiptNo: "HKSCDA-2026-000099" };
      },
    }),
  ).rejects.toBeInstanceOf(ReceiptNotDownloadableError);
  expect(issued).toEqual([]);
});
