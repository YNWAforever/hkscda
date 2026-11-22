/**
 * The single public origin for anything rendered into HTML: canonicals, Open
 * Graph URLs, JSON-LD, robots and the sitemap.
 *
 * Use the stable production alias until the custom domain serves these routes.
 * Set VITE_PUBLIC_SITE_ORIGIN at build time when the domain cutover is complete.
 */
const DEFAULT_PUBLIC_SITE_ORIGIN = "https://hkscda.vercel.app";

function normalise(origin: string): string {
  const trimmed = origin.trim().replace(/\/+$/, "");
  try {
    return new URL(trimmed).origin;
  } catch {
    return DEFAULT_PUBLIC_SITE_ORIGIN;
  }
}

export const PUBLIC_SITE_ORIGIN = normalise(
  import.meta.env?.VITE_PUBLIC_SITE_ORIGIN ?? DEFAULT_PUBLIC_SITE_ORIGIN,
);

/** Absolute URL for a root-relative path. */
export function publicUrl(path = "/"): string {
  if (!path.startsWith("/")) return `${PUBLIC_SITE_ORIGIN}/${path}`;
  return `${PUBLIC_SITE_ORIGIN}${path}`;
}

/** The share image for a page with no photo of its own. */
export const DEFAULT_SHARE_IMAGE = "/brand/hkscda-logo-primary.jpg";

/**
 * Absolute URL for an image that may be stored root-relative, bundled by Vite
 * (`/assets/…`), or missing. Social crawlers resolve nothing: an Open Graph
 * image must be absolute or the share card goes blank.
 */
export function absolutePublicUrl(value: string | null | undefined): string {
  const trimmed = value?.trim();
  if (!trimmed) return publicUrl(DEFAULT_SHARE_IMAGE);
  try {
    return new URL(trimmed, PUBLIC_SITE_ORIGIN).toString();
  } catch {
    return publicUrl(DEFAULT_SHARE_IMAGE);
  }
}
