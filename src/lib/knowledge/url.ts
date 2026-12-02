/**
 * Whether a staff-entered external link is a usable HTTPS URL.
 *
 * The knowledge editor and the API schema share this so a value that reaches the server through a
 * stale or scripted client is rejected as an ordinary validation issue instead of throwing out of
 * the schema's refinement (which used to surface as a 500).
 */
export function isHttpsUrl(value: string): boolean {
  const text = value.trim();
  if (!text) return false;
  try {
    const url = new URL(text);
    return url.protocol === "https:" && Boolean(url.hostname);
  } catch {
    return false;
  }
}
