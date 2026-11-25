import { expect, test } from "bun:test";
import { downloadBatchZip, prepareBatchReceipts, resumeBatch } from "./importReceiptActions";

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

test("resumes an interrupted batch until no row is pending", async () => {
  const remaining = [150, 50, 0];
  const paths: string[] = [];
  const progress: number[] = [];
  const result = await resumeBatch(
    "saved",
    "staff",
    (value) => progress.push(value.remainingCount),
    async <T>(path: string, init?: RequestInit, actor?: string) => {
      expect(actor).toBe("staff");
      expect(init?.method).toBe("POST");
      paths.push(path);
      const left = remaining.shift() ?? 0;
      return {
        batchId: "saved",
        importedCount: 100,
        failedCount: 0,
        remainingCount: left,
        rows: [{ ordinal: 1, rowId: "r", status: "imported", donationId: "d", errorCode: null }],
      } as T;
    },
  );
  expect(paths).toEqual(Array(3).fill("/api/admin/donations/imports/saved/resume"));
  expect(progress).toEqual([150, 50, 0]);
  expect(result).toMatchObject({ importedCount: 300, remainingCount: 0 });
});

test("stops resuming when a call makes no progress", async () => {
  let calls = 0;
  const result = await resumeBatch(
    "stuck",
    undefined,
    () => {},
    async <T>() => {
      calls += 1;
      return {
        batchId: "stuck",
        importedCount: 0,
        failedCount: 0,
        remainingCount: 4,
        rows: [],
      } as T;
    },
  );
  expect(calls).toBe(1);
  expect(result.remainingCount).toBe(4);
});
