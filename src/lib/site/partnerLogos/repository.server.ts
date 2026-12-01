import type { SupabaseClient } from "@supabase/supabase-js";

import { originalPartnerLogos } from "./originals";
import { PARTNER_LOGO_PREFIX } from "./schemas";
import type { PartnerLogo, PartnerLogoCommand } from "./types";

/** The public bucket the logos are uploaded to (image/jpeg, image/png, image/webp). */
export const PARTNER_LOGO_BUCKET = "content-media";

type StoredPartnerLogo = {
  id: string;
  name: string;
  image_path: string;
  width: number;
  height: number;
  sort_order: number;
  is_active: boolean;
};

function toPartnerLogo(client: SupabaseClient, row: StoredPartnerLogo): PartnerLogo {
  return {
    id: row.id,
    name: row.name,
    imagePath: row.image_path,
    imageUrl: partnerLogoPublicUrl(client, row.image_path),
    width: row.width,
    height: row.height,
    sortOrder: row.sort_order,
    isActive: row.is_active,
  };
}

export async function listPartnerLogos(client: SupabaseClient): Promise<PartnerLogo[]> {
  const { data, error } = await client
    .from("site_partner_logo")
    .select("id,name,image_path,width,height,sort_order,is_active")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true })
    .returns<StoredPartnerLogo[]>();
  if (error) throw error;
  return (data ?? []).map((row) => toPartnerLogo(client, row));
}

export async function mutatePartnerLogo(
  client: SupabaseClient,
  actorUserId: string,
  command: PartnerLogoCommand,
): Promise<unknown> {
  const operation =
    command.action === "save"
      ? "upsert"
      : command.action === "toggle"
        ? command.active
          ? "activate"
          : "deactivate"
        : command.action;
  const id =
    command.action === "save"
      ? (command.logo.id ?? null)
      : command.action === "reorder"
        ? null
        : command.id;
  const payload =
    command.action === "save"
      ? command.logo
      : command.action === "toggle"
        ? { isActive: command.active }
        : command.action === "reorder"
          ? { ids: command.ids }
          : {};
  const { data, error } = await client.rpc("mutate_site_partner_logo_with_audit", {
    p_actor_user_id: actorUserId,
    p_operation: operation,
    p_id: id,
    p_payload: payload,
  });
  if (error) throw error;
  return data as unknown;
}

export async function createPartnerLogoUpload(
  client: SupabaseClient,
  input: { fileName: string; contentType: string },
): Promise<{ path: string; token: string }> {
  const extension =
    input.contentType === "image/png" ? "png" : input.contentType === "image/webp" ? "webp" : "jpg";
  const base = input.fileName
    .replace(/\.[^.]+$/u, "")
    .replace(/[^A-Za-z0-9_-]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 60);
  const path = `${PARTNER_LOGO_PREFIX}${base || "logo"}-${crypto.randomUUID()}.${extension}`;
  const { data, error } = await client.storage
    .from(PARTNER_LOGO_BUCKET)
    .createSignedUploadUrl(path);
  if (error) throw error;
  if (!data?.token) throw new Error("missing_partner_logo_upload_token");
  return { path: data.path, token: data.token };
}

export function partnerLogoPublicUrl(client: SupabaseClient, imagePath: string): string {
  const original = originalPartnerLogos.find((logo) => logo.url === `/${imagePath}`);
  return (
    original?.url ?? client.storage.from(PARTNER_LOGO_BUCKET).getPublicUrl(imagePath).data.publicUrl
  );
}
