/**
 * Whether the pre-built subset face can draw every character in `text`. The subset carries
 * the receipt's fixed copy, ASCII and Big5 level-1; a donor name or campaign outside that set
 * has to fall back to the full Noto Sans HK face.
 */
export async function subsetCoversAll(subsetBytes: Uint8Array, text: string): Promise<boolean> {
  // Imported lazily so loading this module does not pull pdf-lib/fontkit into the process.
  const { default: fontkit } = await import("@pdf-lib/fontkit");
  const font = fontkit.create(subsetBytes);
  const seen = new Set<string>();
  for (const character of text) {
    if (seen.has(character)) continue;
    seen.add(character);
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined) continue;
    if (codePoint < 0x20) continue;
    if (!font.hasGlyphForCodePoint(codePoint)) return false;
  }
  return true;
}
