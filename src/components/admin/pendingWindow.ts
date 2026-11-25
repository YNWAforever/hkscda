/**
 * A tab opened synchronously inside a click, then pointed at a URL that is only known after an
 * awaited fetch. Browsers block `window.open` once the click's user activation is spent, so a
 * signed-URL download must open its tab first and navigate it second. Same approach as
 * `donations/receiptWindow.ts`, without the receipt-specific naming.
 */
export type PendingWindowHandle = {
  opener: unknown;
  location: { href: string };
  close: () => void;
};

export type PendingWindowOpen = (
  url?: string,
  target?: string,
  features?: string,
) => PendingWindowHandle | null;

function defaultOpenWindow(...args: Parameters<PendingWindowOpen>) {
  return window.open(...args) as PendingWindowHandle | null;
}

/**
 * Opens the blank tab a link will load into. `window.open(..., "noopener")` always returns null,
 * so the opener is cut by hand instead.
 */
export function openPendingWindow(openWindow: PendingWindowOpen = defaultOpenWindow) {
  const opened = openWindow("", "_blank");
  if (opened) opened.opener = null;
  return opened;
}

/** Sends the pending tab to `url`, or the current page when no tab could be opened. */
export function showInPendingWindow(
  url: string,
  pending: PendingWindowHandle | null,
  currentLocation: { href: string } = window.location,
) {
  if (pending) pending.location.href = url;
  else currentLocation.href = url;
}

/**
 * Opens the pending tab synchronously (call this directly from the click handler, before any
 * await), then resolves the URL and navigates the tab to it. If resolving fails, the empty tab
 * is closed and the error is rethrown for the caller to report.
 */
export async function openResolvedUrlInPendingWindow(
  resolveUrl: () => Promise<string>,
  {
    openWindow = defaultOpenWindow,
    currentLocation,
  }: { openWindow?: PendingWindowOpen; currentLocation?: { href: string } } = {},
): Promise<void> {
  const pending = openPendingWindow(openWindow);
  let url: string;
  try {
    url = await resolveUrl();
  } catch (error) {
    pending?.close();
    throw error;
  }
  showInPendingWindow(url, pending, currentLocation ?? window.location);
}
