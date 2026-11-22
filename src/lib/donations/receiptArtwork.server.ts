import logoUrl from "../../assets/receipt/logo.jpg?url";
import sealUrl from "../../assets/receipt/seal.png?url";

import { getAppUrl } from "../appUrl.server";
import { createReceiptFontLoader } from "./receiptFont.server";

/**
 * The printed receipt carries the association logo and its company seal. Both are
 * fetched once per server instance, like the receipt font, so a receipt run does not
 * re-download artwork for every PDF.
 */
async function load(url: string, label: string) {
  const response = await fetch(new URL(url, getAppUrl()).toString());
  if (!response.ok) throw new Error(`Failed to load receipt ${label}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

export const loadReceiptLogo = createReceiptFontLoader(() => load(logoUrl, "logo"));
export const loadReceiptSeal = createReceiptFontLoader(() => load(sealUrl, "seal"));
