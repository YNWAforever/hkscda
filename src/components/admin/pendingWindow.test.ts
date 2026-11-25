import { describe, expect, test } from "bun:test";

import {
  openResolvedUrlInPendingWindow,
  type PendingWindowHandle,
  type PendingWindowOpen,
} from "./pendingWindow";

function fakeWindow() {
  const handle: PendingWindowHandle & { closed: boolean } = {
    opener: "admin-page",
    location: { href: "" },
    closed: false,
    close() {
      handle.closed = true;
    },
  };
  return handle;
}

describe("openResolvedUrlInPendingWindow", () => {
  test("opens the tab before the URL resolves, then navigates it", async () => {
    const events: string[] = [];
    const tab = fakeWindow();
    const openWindow: PendingWindowOpen = (url, target) => {
      events.push(`open:${url}:${target}`);
      return tab;
    };
    let resolve: (url: string) => void = () => {};
    const done = openResolvedUrlInPendingWindow(
      () => {
        events.push("fetch");
        return new Promise<string>((r) => (resolve = r));
      },
      { openWindow, currentLocation: { href: "/admin" } },
    );
    // The tab is open synchronously, inside the click, before anything is awaited.
    expect(events).toEqual(["open::_blank", "fetch"]);
    expect(tab.opener).toBeNull();
    resolve("https://signed.example/file.pdf");
    await done;
    expect(tab.location.href).toBe("https://signed.example/file.pdf");
    expect(tab.closed).toBe(false);
  });

  test("closes the empty tab and rethrows when the URL cannot be resolved", async () => {
    const tab = fakeWindow();
    const current = { href: "/admin" };
    await expect(
      openResolvedUrlInPendingWindow(() => Promise.reject(new Error("forbidden")), {
        openWindow: () => tab,
        currentLocation: current,
      }),
    ).rejects.toThrow("forbidden");
    expect(tab.closed).toBe(true);
    expect(current.href).toBe("/admin");
  });

  test("falls back to the current page when the tab was blocked", async () => {
    const current = { href: "/admin" };
    await openResolvedUrlInPendingWindow(() => Promise.resolve("https://signed.example/a"), {
      openWindow: () => null,
      currentLocation: current,
    });
    expect(current.href).toBe("https://signed.example/a");
  });
});

test("internship attachments open through the pending window, not window.open after an await", async () => {
  const source = await Bun.file(
    new URL("./internships/InternshipManagement.tsx", import.meta.url),
  ).text();
  expect(source).not.toContain("window.open(");
  expect(source).toContain("openResolvedUrlInPendingWindow(");
});
