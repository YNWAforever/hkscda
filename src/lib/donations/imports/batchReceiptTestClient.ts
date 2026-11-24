import { createClient } from "@supabase/supabase-js";

type Row = {
  donation_id: string | null;
  ordinal: number;
  id?: string;
  amount_cents?: number | null;
  receipt_id?: string | null;
  status?: string;
  refunded_cents?: number;
};
type Receipt = {
  id: string;
  donation_ids: string[];
  receipt_no: string;
  pdf_url: string | null;
  status?: string;
};

/** Exercise the real PostgREST builder without contacting a database. */
export function batchReceiptTestClient(rows: Row[], receipts: Receipt[] = []) {
  const updates: Array<Record<string, unknown>> = [];
  const client = createClient("https://example.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: Object.assign(
        async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = new URL(String(input));
          const query = url.searchParams;
          if (url.pathname.endsWith("/donation_import_row")) {
            if (init?.method === "PATCH") {
              updates.push(JSON.parse(String(init.body)));
              return new Response(null, { status: 204 });
            }
            if (query.get("batch_id") === null) throw new Error("Missing batch constraint");
            const after = Number(query.get("ordinal")?.replace("gt.", ""));
            const selected = query.get("id")?.slice(4, -1).split(",");
            return Response.json(
              rows
                .filter(
                  (row) => row.ordinal > after && (!selected || selected.includes(row.id ?? "")),
                )
                .slice(0, Number(query.get("limit")))
                .map((row) => ({
                  status: "imported",
                  donation: {
                    amount_cents: row.amount_cents ?? 10000,
                    receipt_requested: true,
                    refunded_cents: row.refunded_cents ?? 0,
                  },
                  ...row,
                })),
            );
          }
          if (url.pathname.endsWith("/receipt")) {
            if (query.has("receipt_no")) return Response.json({ id: "receipt-1" });
            const ids = query.get("donation_ids")?.slice(4, -1).split(",");
            return Response.json(
              receipts
                .filter((r) => r.donation_ids.some((id) => ids?.includes(id)))
                .map((r) => ({ status: "issued", ...r })),
            );
          }
          throw new Error(`Unexpected path ${url.pathname}`);
        },
        { preconnect: fetch.preconnect },
      ),
    },
  });
  return { client, updates };
}
