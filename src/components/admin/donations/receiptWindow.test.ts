import { describe, expect, test } from "bun:test";

import { openPendingReceiptWindow, showReceipt, type ReceiptWindowHandle } from "./receiptWindow";

function handle(): ReceiptWindowHandle {
  return { opener: "admin", location: { href: "about:blank" }, close: () => {} };
}

describe("receipt download window", () => {
  test("opens a usable tab without the noopener feature and cuts its opener", () => {
    const opened = handle();
    const calls: unknown[][] = [];
    const result = openPendingReceiptWindow((...args) => {
      calls.push(args);
      return opened;
    });
    expect(calls).toEqual([["", "_blank"]]);
    expect(result).toBe(opened);
    expect(opened.opener).toBeNull();
  });

  test("loads the receipt in the pending tab, leaving the admin page where it is", () => {
    const pending = handle();
    const current = { href: "https://admin.example/admin" };
    showReceipt("https://signed.example/r.pdf", pending, current);
    expect(pending.location.href).toBe("https://signed.example/r.pdf");
    expect(current.href).toBe("https://admin.example/admin");
  });

  test("falls back to the current page when the tab was blocked", () => {
    const current = { href: "https://admin.example/admin" };
    showReceipt("https://signed.example/r.pdf", null, current);
    expect(current.href).toBe("https://signed.example/r.pdf");
  });
});
