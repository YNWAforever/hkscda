// Exercise the compiled staff endpoint from the deployed function's working directory.
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buffer } from "node:stream/consumers";
import { PDFDocument } from "pdf-lib";

const receiptNo = "HKSCDA-2026-009999";
const pdfPath = `2026/${receiptNo}.pdf`;
const issuedAt = "2026-01-12T00:00:00Z";
const donation = {
  id: "donation-1",
  amount_cents: 10000,
  refunded_cents: 0,
  receipt_requested: true,
  contact_name: "測試龘",
  created_at: issuedAt,
  purpose: "general",
  supporter_id: "supporter-1",
};
const row = { id: "row-1", ordinal: 1, status: "imported", donation_id: donation.id, donation };
const receipt = {
  id: "receipt-1",
  receipt_no: receiptNo,
  status: "issued",
  donation_ids: [donation.id],
  pdf_url: null,
};
let uploads = 0;
let allocations = 0;
let linked = false;
let rejectUpload = true;
const unexpected = [];
const fixture = createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, "http://localhost");
  let result;
  try {
    if (pathname === "/auth/v1/user") result = { id: "staff-1", email: "staff@example.invalid" };
    else if (pathname === "/rest/v1/admin_user")
      result = [{ role: "treasurer", status: "active", auth_user_id: "staff-1" }];
    else if (pathname === "/rest/v1/donation_import_row" && req.method === "GET") result = [row];
    else if (pathname === "/rest/v1/payment") result = [{ donation }];
    else if (pathname === "/rest/v1/rpc/issue_receipt_with_audit") {
      const body = JSON.parse(await buffer(req));
      assert.equal(body.p_donation_id, donation.id);
      assert.equal(body.p_actor, "staff-1");
      allocations++;
      result = [{ ...receipt, receipt_id: receipt.id, tax_year: 2026, issued_at: issuedAt }];
    } else if (pathname === `/storage/v1/object/receipts/${pdfPath}` && req.method === "POST") {
      const bytes = await buffer(req);
      assert.equal(req.headers["content-type"], "application/pdf");
      assert.ok(bytes.length <= 5 * 1024 * 1024);
      assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
      if (rejectUpload) {
        res.writeHead(403, { "content-type": "application/json" });
        res.end(JSON.stringify({ message: "Storage upload denied" }));
        return;
      }
      uploads++;
      result = { Key: `receipts/${pdfPath}` };
    } else if (pathname === "/rest/v1/receipt" && req.method === "PATCH") {
      assert.equal(searchParams.get("id"), `eq.${receipt.id}`);
      assert.deepEqual(JSON.parse(await buffer(req)), { pdf_url: pdfPath });
      receipt.pdf_url = pdfPath;
    } else if (pathname === "/rest/v1/receipt" && req.method === "GET") {
      result = searchParams.has("receipt_no") ? { id: receipt.id } : [receipt];
    } else if (pathname === "/rest/v1/donation_import_row" && req.method === "PATCH") {
      assert.deepEqual(JSON.parse(await buffer(req)), { receipt_id: receipt.id });
      linked = true;
    } else {
      throw new Error(`Unexpected ${req.method} ${pathname}`);
    }
    res.writeHead(result === undefined ? 204 : 200, { "content-type": "application/json" });
    res.end(JSON.stringify(result));
  } catch (error) {
    unexpected.push(error.message);
    res.writeHead(500).end();
  }
});
fixture.listen(0, "127.0.0.1");
await once(fixture, "listening");
try {
  process.env.SUPABASE_URL = `http://127.0.0.1:${fixture.address().port}`;
  process.env.APP_URL = process.env.SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "local-fixture";
  process.env.SUPABASE_RECEIPT_BUCKET = "receipts";
  const outputDir = resolve(".vercel/output");
  const buildConfig = JSON.parse(await readFile(resolve(outputDir, "config.json"), "utf8"));
  assert.equal(buildConfig.version, 3);
  const serverRoute = buildConfig.routes.find((route) => route.src === "/(.*)" && route.dest);
  assert.equal(serverRoute?.dest, "/__server");
  process.chdir(resolve(outputDir, "functions", `${serverRoute.dest.slice(1)}.func`));
  const functionConfig = JSON.parse(await readFile(".vc-config.json", "utf8"));
  const { default: handler } = await import(pathToFileURL(resolve(functionConfig.handler)).href);
  async function prepare() {
    const res = await handler.fetch(
      new Request("http://localhost/api/admin/donations/imports/saved/receipts", {
        method: "POST",
        headers: { authorization: "Bearer fixture", "content-type": "application/json" },
        body: "{}",
      }),
    );
    assert.equal(res.status, 200);
    return res.json();
  }
  const denied = await prepare();
  assert.deepEqual(unexpected, []);
  assert.equal(denied.rows[0].errorCode, "pdf_upload_failed");
  assert.equal(receipt.pdf_url, null);
  assert.equal(linked, false);
  rejectUpload = false;
  const repaired = await prepare();
  assert.equal(repaired.failedCount, 0, JSON.stringify(repaired.rows));
  assert.equal(repaired.issuedCount, 1);
  assert.equal(repaired.rows[0].receiptNo, receiptNo);
  assert.equal(receipt.pdf_url, pdfPath);
  assert.equal(linked, true);
  assert.equal((await prepare()).issuedCount, 0);
  assert.equal(allocations, 2);
  assert.equal(uploads, 1);
  assert.deepEqual(unexpected, []);
  console.log(
    "Packaged receipt repaired, parsed and linked. Retry preserved the original number and PDF.",
  );
} finally {
  fixture.closeAllConnections();
  fixture.close();
}
