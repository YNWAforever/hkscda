import { readFileSync } from "node:fs";
import { createServer } from "node:http";

/**
 * A PostgREST-shaped fixture for the brand verifier (plan WP-0f).
 *
 * The verifier fails on console errors and failed requests, so running it with no
 * reachable Supabase produced noise that had nothing to do with the brand: DNS
 * failures on every browser query. This answers the handful of shapes the public
 * pages actually issue, deterministically and read-only, so the verifier reports
 * on layout and tokens rather than on connectivity.
 *
 * Read-only, no PII, fixed ids and timestamps.
 *
 * Deviation worth knowing: image_url points at /brand/hkscda-logo-primary.jpg
 * rather than a file under src/assets. Those are bundled by Vite under hashed
 * names and are not addressable by a fixed URL, so pointing at them would make the
 * verifier report asset 404s - the opposite of the intent.
 */
const PORT = Number(process.env.FIXTURE_PORT ?? 54329);
const HOST = process.env.FIXTURE_HOST ?? "127.0.0.1";
const IMAGE = "/brand/hkscda-logo-primary.jpg";
const STAMP = "2026-08-01T00:00:00.000Z";
const PAYMENT_FIXTURE_MODE = process.env.PAYMENT_FIXTURE_MODE ?? "paypal";

// Proposed website-correction content, used only by this local read-only fixture.
const ADOPTION_FEES = [
  ["dog", "Typical Species 一般品種", "1,000", true],
  [
    "dog",
    "唐狗領養（全包，無額外費用） / Mongrel adoption (all inclusive, no extra fees)",
    "500",
    true,
  ],
  ["dog", "PROHEART Injection", "300–600", true],
  [
    "dog",
    "五合一疫苗（每劑；唐狗全包領養不另收費） / 5-in-1 vaccine (per dose; no extra charge for all-inclusive mongrel adoption)",
    "250",
    true,
  ],
  ["dog", "Desex (Female)", "1,500–2,000", true],
  ["dog", "Desex (Male)", "1,000–1,500", true],
  ["cat", "Typical Species 一般品種", "1,000", true],
  ["cat", "DSH 唐貓", "500", true],
  ["cat", "三合一疫苗（每劑） / 3-in-1 vaccine (per dose)", "250", true],
  ["cat", "Desex (Female)", "1,500–2,000", true],
  ["cat", "Desex (Male)", "1,000–1,500", true],
  ["cat", "Bath", "400", false],
  ["cat", "Small Cage", "150", true],
  ["cat", "Big Cage Rental", "400", true],
].map(([animal_type, item_name, price_hkd, is_published], index) => ({
  id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
  animal_type,
  item_name,
  price_hkd,
  is_published,
  sort_order: index,
}));

function animal(index, type, gender, age) {
  const n = String(index).padStart(2, "0");
  return {
    id: `00000000-0000-4000-8000-0000000000${n}`,
    type,
    name: type === "cat" ? `測試貓 ${n}` : type === "dog" ? `測試狗 ${n}` : `助養動物 ${n}`,
    name_en: null,
    gender,
    age,
    age_en: null,
    description: "此為 CI 佈景資料，不代表真實動物。",
    description_en: null,
    notes: null,
    notes_en: null,
    status: "available",
    publication_state: "published",
    adoption_eligible: type === "cat" || type === "dog",
    sponsorship_eligible: type === "sponsor",
    retired_at: null,
    image_url: index % 3 === 0 ? null : IMAGE,
    // A non-central crop so the verifier can see object-position taking effect.
    image_focal_x: index === 1 ? 20 : 50,
    image_focal_y: index === 1 ? 70 : 50,
    public_profile: {
      code: `${type === "cat" ? "C" : type === "dog" ? "D" : "S"}${n}`,
      // Null birthday preserves the existing age bands across calendar years.
      birthday: null,
      neutered: index % 3 === 0 ? null : index % 3 === 1,
      suitability: index % 3 === 0 ? null : index % 3 === 1 ? "newbie" : "experienced",
      personality: index % 3 === 0 ? null : "性格溫和，喜歡安靜的陪伴。",
      health: index % 3 === 0 ? null : "此為本機驗證的照顧資料。",
      story: index % 3 === 0 ? null : "此為本機驗證的動物故事，不代表真實動物。",
      recordDate: index % 3 === 0 ? null : "2026-08-01",
    },
    created_at: STAMP,
    updated_at: STAMP,
  };
}

const AGES = ["約 3 個月", "約 2 歲", "約 8 歲"];
const ANIMALS = [
  ...Array.from({ length: 6 }, (_, i) =>
    animal(i + 1, "cat", i % 2 ? "male" : "female", AGES[i % 3]),
  ),
  ...Array.from({ length: 6 }, (_, i) =>
    animal(i + 11, "dog", i % 2 ? "male" : "female", AGES[i % 3]),
  ),
  ...Array.from({ length: 3 }, (_, i) =>
    animal(i + 21, "sponsor", i % 2 ? "male" : "female", AGES[i % 3]),
  ),
  {
    ...animal(31, "cat", "female", "約 4 歲"),
    status: "adopted",
    name: "已移除測試貓",
  },
];

const PAYMENT_METHODS =
  PAYMENT_FIXTURE_MODE === "empty"
    ? []
    : [
        {
          method: "paypal",
          display_label_zh: "PayPal",
          display_label_en: "PayPal",
          details: {},
          state: "published",
          is_publicly_visible: true,
          sort_order: 1,
        },
      ];

const FAQ_ENTRIES = [
  {
    id: "fixture-sponsorship",
    category: "sponsorship",
    question_zh: "助養如何運作？",
    question_en: "How does sponsorship work?",
    answer_zh: "此為本機驗證用固定答案。",
    answer_en: "This is a fixed local verification answer.",
    keywords_zh: ["助養"],
    keywords_en: ["sponsorship"],
    cta_key: null,
    sensitive: false,
    sort_order: 1,
    is_active: true,
    created_at: STAMP,
    updated_at: STAMP,
  },
  {
    id: "fixture-adoption",
    category: "adoption",
    question_zh: "如何申請領養？",
    question_en: "How do I apply to adopt?",
    answer_zh: "此為本機驗證用固定答案。",
    answer_en: "This is a fixed local verification answer.",
    keywords_zh: ["領養"],
    keywords_en: ["adoption"],
    cta_key: null,
    sensitive: false,
    sort_order: 2,
    is_active: true,
    created_at: STAMP,
    updated_at: STAMP,
  },
];
/** PostgREST encodes filters as column=op.value, e.g. type=eq.cat */
function applyFilters(rows, params) {
  let out = rows;
  for (const [key, raw] of params.entries()) {
    if (["select", "order", "offset", "limit"].includes(key)) continue;
    const [op, ...rest] = raw.split(".");
    const value = rest.join(".");
    if (op === "eq") out = out.filter((row) => String(row[key]) === value);
    else if (op === "in") {
      const list = value.startsWith("(") && value.endsWith(")") ? value.slice(1, -1) : value;
      const set = new Set(list.split(","));
      out = out.filter((row) => set.has(String(row[key])));
    } else if (op === "is" && value === "null") {
      out = out.filter((row) => row[key] === null);
    }
  }
  return out;
}

function applyOrder(rows, order) {
  if (!order) return rows;
  const clauses = order.split(",").map((c) => {
    const [column, ...mods] = c.split(".");
    return { column, desc: mods.includes("desc") };
  });
  return [...rows].sort((a, b) => {
    for (const { column, desc } of clauses) {
      const av = a[column] ?? "";
      const bv = b[column] ?? "";
      if (av === bv) continue;
      return (av < bv ? -1 : 1) * (desc ? -1 : 1);
    }
    return 0;
  });
}

function cors(res) {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-headers", "*");
  res.setHeader("access-control-expose-headers", "content-range");
  res.setHeader("access-control-allow-methods", "GET,POST,OPTIONS,HEAD");
}

function json(res, status, body, headers = {}) {
  cors(res);
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

const server = createServer((req, res) => {
  // The fixture is a different origin from the preview server, so the browser
  // preflights every Supabase call. Without this the queries never leave.
  if (req.method === "OPTIONS") {
    cors(res);
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url ?? "/", `http://${HOST}:${PORT}`);
  const path = url.pathname;

  if (path.startsWith("/auth/v1/")) {
    json(res, 401, { message: "unauthenticated fixture" });
    return;
  }

  if (req.method === "POST" && path === "/rest/v1/rpc/read_published_content_snapshots") {
    json(res, 200, { total: 0, rows: [] });
    return;
  }

  if (
    req.method === "POST" &&
    (path === "/rest/v1/rpc/public_animal_listing_page" ||
      path === "/rest/v1/rpc/public_animal_listing_page_with_framing")
  ) {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      try {
        const filters = JSON.parse(body).p_filters;
        const ageBand = (age) => {
          const match = age.match(/^約\s*(\d+)\s*(個月|歲)$/u);
          if (!match) return "unknown";
          const months = Number(match[1]) * (match[2] === "歲" ? 12 : 1);
          return months < 12 ? "bb" : months < 96 ? "adult" : "senior";
        };
        const query = String(filters.query ?? "").trim().toLowerCase();
        const eligible = ANIMALS.filter((row) =>
          row.publication_state === "published" &&
          ["available", "fostered"].includes(row.status) &&
          row.retired_at === null &&
          (filters.purpose === "adoption"
            ? row.adoption_eligible && row.type === filters.species
            : row.sponsorship_eligible) &&
          (filters.ageBand === "all" || ageBand(row.age) === filters.ageBand) &&
          (filters.gender === "all" || row.gender === filters.gender) &&
          (!filters.hasPhoto || Boolean(row.image_url?.trim())) &&
          (!query || [row.name, row.name_en, row.public_profile.code].some((value) =>
            String(value ?? "").toLowerCase().includes(query))) &&
          (!filters.neutered || filters.neutered === "all" ||
            (filters.neutered === "unknown"
              ? row.public_profile.neutered === null
              : row.public_profile.neutered === (filters.neutered === "yes"))) &&
          (!filters.suitability || filters.suitability === "all" ||
            (filters.suitability === "unknown"
              ? row.public_profile.suitability === null
              : row.public_profile.suitability === filters.suitability))
        );
        const ordered = filters.sort === "oldest" ? [...eligible].reverse() : eligible;
        const page = Number(filters.page);
        const pageSize = Number(filters.pageSize);
        const items = ordered.slice((page - 1) * pageSize, page * pageSize).map(({ notes, notes_en, ...row }) => ({
          ...row,
          description: null,
          description_en: null,
        }));
        json(res, 200, { items, total: eligible.length, page });
      } catch {
        json(res, 400, { code: "22023", message: "Invalid public listing filters" });
      }
    });
    return;
  }

  if (req.method === "POST" && path.startsWith("/rest/v1/rpc/")) {
    json(res, 200, []);
    return;
  }

  if (path === "/rest/v1/adoption_instruction_revisions") {
    const content = JSON.parse(
      readFileSync(
        new URL(
          "../../supabase/migrations/20260926152438_adoption_instruction_page_cms.sql",
          import.meta.url,
        ),
        "utf8",
      ).split("$adoption_instruction_content$")[1],
    );
    const rows = applyFilters(
      [
        {
          id: "44444444-4444-4444-8444-444444444444",
          page_key: "adoption-instructions",
          revision_number: 1,
          state: "published",
          content,
          source_revision_id: null,
          version: 1,
          created_by: null,
          updated_by: null,
          published_by: null,
          published_at: STAMP,
          created_at: STAMP,
          updated_at: STAMP,
        },
      ],
      url.searchParams,
    );
    json(
      res,
      200,
      String(req.headers.accept ?? "").includes("application/vnd.pgrst.object+json")
        ? (rows[0] ?? null)
        : rows,
    );
    return;
  }

  if (path === "/rest/v1/adoption_fees") {
    const filtered = applyOrder(
      applyFilters(ADOPTION_FEES, url.searchParams),
      url.searchParams.get("order"),
    );
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? filtered.length);
    const page = filtered.slice(offset, offset + limit);
    const wantsCount = String(req.headers["prefer"] ?? "").includes("count=exact");
    const headers = wantsCount
      ? {
          "content-range": page.length
            ? offset + "-" + (offset + page.length - 1) + "/" + filtered.length
            : "*/" + filtered.length,
        }
      : {};
    json(res, wantsCount ? 206 : 200, page, headers);
    return;
  }

  if (path === "/rest/v1/payment_public_config") {
    const filtered = applyOrder(
      applyFilters(PAYMENT_METHODS, url.searchParams),
      url.searchParams.get("order"),
    );
    json(res, 200, filtered);
    return;
  }

  if (path === "/rest/v1/animals") {
    const filtered = applyOrder(
      applyFilters(ANIMALS, url.searchParams),
      url.searchParams.get("order"),
    );
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = url.searchParams.get("limit");

    let from = offset;
    let to = limit ? offset + Number(limit) - 1 : filtered.length - 1;
    const range = req.headers["range"];
    if (typeof range === "string" && range.includes("-")) {
      const [a, b] = range.split("-").map(Number);
      if (Number.isFinite(a)) from = a;
      if (Number.isFinite(b)) to = b;
    }

    const page = filtered.slice(from, to + 1);
    const wantsCount = String(req.headers["prefer"] ?? "").includes("count=exact");
    const headers = wantsCount
      ? { "content-range": `${from}-${from + Math.max(page.length - 1, 0)}/${filtered.length}` }
      : {};
    if (String(req.headers.accept ?? "").includes("application/vnd.pgrst.object+json")) {
      if (page.length !== 1) {
        json(res, 406, {
          code: "PGRST116",
          details: `The result contains ${page.length} rows`,
          message: "JSON object requested, multiple (or no) rows returned",
        });
      } else json(res, 200, page[0], headers);
    } else json(res, wantsCount ? 206 : 200, page, headers);
    return;
  }

  if (path === "/rest/v1/faq_entry") {
    const rows = applyOrder(
      applyFilters(FAQ_ENTRIES, url.searchParams),
      url.searchParams.get("order"),
    );
    json(res, 200, rows);
    return;
  }
  if (path.startsWith("/rest/v1/")) {
    json(res, 200, []);
    return;
  }

  json(res, 404, { message: "not found in fixture", path });
});

server.listen(PORT, HOST, () => {
  console.log(`supabase fixture listening on http://${HOST}:${PORT} (${ANIMALS.length} animals)`);
});
