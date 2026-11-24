import { readFile } from "node:fs/promises";
import { createReceiptFontLoader } from "./receiptFont.server";

export const loadReceiptLogo = createReceiptFontLoader(() =>
  readFile("src/assets/receipt/logo.jpg"),
);
export const loadReceiptSeal = createReceiptFontLoader(() =>
  readFile("src/assets/receipt/seal.png"),
);
