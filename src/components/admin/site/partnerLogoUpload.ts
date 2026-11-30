import { fetchAdminJson } from "../../../lib/admin/http";
import { supabase } from "../../../lib/supabase";

export const PARTNER_LOGO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const PARTNER_LOGO_MAX_BYTES = 8 * 1024 * 1024;

export type PartnerLogoUploadFailure = "type" | "size" | "upload";

export type PartnerLogoUploadResult =
  | { ok: true; imagePath: string }
  | { ok: false; reason: PartnerLogoUploadFailure };

type UploadTarget = { bucket: string; path: string; token: string };

export type UploadPartnerLogoDeps = {
  requestTarget?: (file: File) => Promise<UploadTarget>;
  upload?: (target: UploadTarget, file: File) => Promise<{ error: unknown }>;
};

/**
 * Uploads one logo to the public content-media bucket through a signed upload URL chosen by
 * the server, so the browser never writes over an existing object and the bucket keeps
 * enforcing its own type and size limits.
 */
export async function uploadPartnerLogo(
  file: File,
  deps: UploadPartnerLogoDeps = {},
): Promise<PartnerLogoUploadResult> {
  if (!(PARTNER_LOGO_MIME_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, reason: "type" };
  }
  if (file.size <= 0 || file.size > PARTNER_LOGO_MAX_BYTES) {
    return { ok: false, reason: "size" };
  }

  const requestTarget =
    deps.requestTarget ??
    ((selected: File) =>
      fetchAdminJson<UploadTarget>("/api/admin/site/partner-logos/upload-target", {
        method: "POST",
        body: JSON.stringify({
          fileName: selected.name,
          contentType: selected.type,
          sizeBytes: selected.size,
        }),
      }));
  const upload =
    deps.upload ??
    ((target: UploadTarget, selected: File) =>
      supabase.storage
        .from(target.bucket)
        .uploadToSignedUrl(target.path, target.token, selected, { contentType: selected.type }));

  try {
    const target = await requestTarget(file);
    const { error } = await upload(target, file);
    if (error) return { ok: false, reason: "upload" };
    return { ok: true, imagePath: target.path };
  } catch {
    return { ok: false, reason: "upload" };
  }
}
