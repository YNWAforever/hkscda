import { expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";

import { uploadPartnerLogo } from "../../../components/admin/site/partnerLogoUpload";
import { createPartnerLogoService, readPublicPartnerLogos } from "./service.server";

function fakeClient(rows: unknown[]): SupabaseClient {
  const ordered = Promise.resolve({ data: rows, error: null });
  return {
    from: () => ({
      select: () => ({
        order: () => ({ order: () => ({ returns: () => ordered }) }),
      }),
    }),
    storage: {
      from: () => ({
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn.test/${path}` } }),
      }),
    },
  } as unknown as SupabaseClient;
}

const storedLogo = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Maple Vet",
  image_path: "partners/maple-vet.jpg",
  width: 106,
  height: 106,
  sort_order: 0,
  is_active: true,
};

test("the public list keeps only active logos and gives each a public URL", async () => {
  const logos = await readPublicPartnerLogos(
    fakeClient([
      storedLogo,
      {
        ...storedLogo,
        id: "22222222-2222-4222-8222-222222222222",
        name: "Hidden",
        image_path: "partners/hidden.png",
        is_active: false,
      },
    ]),
  );
  expect(logos).toEqual([
    {
      id: storedLogo.id,
      name: "Maple Vet",
      url: "https://cdn.test/partners/maple-vet.jpg",
      width: 106,
      height: 106,
    },
  ]);
});

test("a logo upload asks for a target, then uploads to the returned path", async () => {
  const uploaded: string[] = [];
  const result = await uploadPartnerLogo(new File(["x"], "logo.png", { type: "image/png" }), {
    requestTarget: async () => ({ bucket: "content-media", path: "partners/logo.png", token: "t" }),
    upload: async (target) => {
      uploaded.push(`${target.bucket}:${target.path}`);
      return { error: null };
    },
  });
  expect(result).toEqual({ ok: true, imagePath: "partners/logo.png" });
  expect(uploaded).toEqual(["content-media:partners/logo.png"]);
});

test("an unsupported type or an oversized file is rejected before any request", async () => {
  let requested = 0;
  const deps = {
    requestTarget: async () => {
      requested += 1;
      return { bucket: "content-media", path: "partners/x.png", token: "t" };
    },
    upload: async () => ({ error: null }),
  };
  const pdf = await uploadPartnerLogo(
    new File(["x"], "logo.pdf", { type: "application/pdf" }),
    deps,
  );
  const huge = await uploadPartnerLogo(
    new File(["x".repeat(9 * 1024 * 1024)], "big.png", { type: "image/png" }),
    deps,
  );
  expect(pdf).toEqual({ ok: false, reason: "type" });
  expect(huge).toEqual({ ok: false, reason: "size" });
  expect(requested).toBe(0);
});

test("an original logo resolves locally and a replacement uses its uploaded image", async () => {
  const service = createPartnerLogoService({
    client: fakeClient([{ ...storedLogo, image_path: "partners/maple-vet.png" }, storedLogo]),
  });
  expect((await service.list()).map((logo) => logo.imageUrl)).toEqual([
    "/partners/maple-vet.png",
    "https://cdn.test/partners/maple-vet.jpg",
  ]);
});

test("show and hide use the audited database operations", async () => {
  const operations: string[] = [];
  const client = {
    rpc: async (_fn: string, args: { p_operation: string }) => {
      operations.push(args.p_operation);
      return { data: {}, error: null };
    },
  } as unknown as SupabaseClient;
  const service = createPartnerLogoService({ client });
  for (const active of [false, true])
    await service.command("staff", { action: "toggle", active, id: storedLogo.id });
  expect(operations).toEqual(["deactivate", "activate"]);
});
