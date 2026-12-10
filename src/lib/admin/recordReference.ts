/**
 * "9e3d35c5-373b-…" → "#9E3D35C5": enough to tell records apart on screen and short enough to
 * read aloud, where the full id wrapped over several lines on a phone. The full id stays
 * available to copy (a title or a link) wherever the short form is shown.
 */
export function shortRecordReference(id: string): string {
  return `#${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}
