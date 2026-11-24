import { readFile } from "node:fs/promises";

export function createReceiptFontLoader(read: () => Promise<Uint8Array>) {
  let cached: Promise<Uint8Array> | undefined;
  return () => {
    cached ??= read().catch((error: unknown) => {
      cached = undefined;
      throw error;
    });
    return cached;
  };
}

export const loadReceiptFont = createReceiptFontLoader(() =>
  readFile("src/assets/fonts/NotoSansHK-Regular.ttf"),
);

/**
 * A pre-subset Noto Sans HK holding the receipt's fixed copy, ASCII and Big5 level-1
 * (the 5,495 common traditional characters), built with fontTools. Embedding it instead of
 * the 7 MB face keeps a receipt around a few hundred kilobytes; anything it cannot draw
 * falls back to the full face.
 */
export const loadReceiptSubsetFont = createReceiptFontLoader(() =>
  readFile("src/assets/fonts/NotoSansHK-Receipt-Big5.ttf"),
);
