import fontUrl from "../../assets/fonts/NotoSansHK-Regular.ttf?url";
import subsetFontUrl from "../../assets/fonts/NotoSansHK-Receipt-Big5.ttf?url";
import { getAppUrl } from "../appUrl.server";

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

export const loadReceiptFont = createReceiptFontLoader(async () => {
  const url = new URL(fontUrl, getAppUrl()).toString();
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to load receipt font: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
});

/**
 * A pre-subset Noto Sans HK holding the receipt's fixed copy, ASCII and Big5 level-1
 * (the 5,495 common traditional characters), built with fontTools. Embedding it instead of
 * the 7 MB face keeps a receipt around a few hundred kilobytes; anything it cannot draw
 * falls back to the full face.
 */
export const loadReceiptSubsetFont = createReceiptFontLoader(async () => {
  const url = new URL(subsetFontUrl, getAppUrl()).toString();
  const response = await fetch(url);
  if (!response.ok) throw new Error("Failed to load receipt subset font: " + response.status);
  return new Uint8Array(await response.arrayBuffer());
});
