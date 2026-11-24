import { expect, test } from "bun:test";
import { downloadBatchZip, prepareBatchReceipts } from "./importReceiptActions";

test("resumes a saved batch by GET and posts only unfinished rows in bounded requests", async () => {
  const calls: string[][] = [];
  const rows = Array.from({ length: 7 }, (_, i) => ({
    id: `r${i}`,
    status: "imported",
    hasPdf: i === 0,
    receiptStatus: i === 1 ? "void" : null,
  }));
  const progress: number[] = [];
  await prepareBatchReceipts(
    "saved",
    "staff",
    (value) => progress.push(value.issuedCount),
    async <T>(path: string, init?: RequestInit, actor?: string) => {
      expect(actor).toBe("staff");
      if (path.endsWith("/saved/rows")) {
        expect(init?.method).toBe("GET");
        return { rows } as T;
      }
      expect(path.endsWith("/saved/receipts")).toBe(true);
      expect(init?.method).toBe("POST");
      const { rowIds } = JSON.parse(String(init?.body)) as { rowIds: string[] };
      calls.push(rowIds);
      return { issuedCount: rowIds.length, failedCount: 0, ineligibleCount: 0, rows: [] } as T;
    },
  );
  expect(calls).toEqual([["r2", "r3", "r4", "r5"], ["r6"]]);
  expect(progress).toEqual([4, 5]);
});

test("downloads the saved batch with GET, includes each PDF and rejects a broken download", async () => {
  const files = ["receipt-A.pdf", "receipt-B.pdf"].map((name) => ({
    name,
    url: `https://example.test/${name}`,
  }));
  const manifest = async <T>(path: string, init?: RequestInit, actor?: string) => {
    expect(path).toBe("/api/admin/donations/imports/saved/receipts/archive?format=files");
    expect(init?.method).toBe("GET");
    expect(actor).toBe("staff");
    return { files } as T;
  };
  const zip = await downloadBatchZip(
    "saved",
    "staff",
    manifest,
    async (url) => new Response(`%PDF-${url}`),
  );
  const bytes = await zip.arrayBuffer();
  const view = new DataView(bytes);
  expect(view.getUint32(0, true)).toBe(0x04034b50);
  expect(view.getUint16(bytes.byteLength - 12, true)).toBe(2);
  for (const file of files) expect(new TextDecoder().decode(bytes)).toContain(`%PDF-${file.url}`);
  await expect(
    downloadBatchZip(
      "saved",
      "staff",
      manifest,
      async (url) => new Response("file", { status: url === files[1].url ? 404 : 200 }),
    ),
  ).rejects.toThrow();
});
