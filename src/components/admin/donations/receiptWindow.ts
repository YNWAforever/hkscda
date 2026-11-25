export type ReceiptWindowHandle = {
  opener: unknown;
  location: { href: string };
  close: () => void;
};

export type ReceiptWindowOpen = (
  url?: string,
  target?: string,
  features?: string,
) => ReceiptWindowHandle | null;

function defaultOpenWindow(...args: Parameters<ReceiptWindowOpen>) {
  return window.open(...args) as ReceiptWindowHandle | null;
}

/**
 * Opens the tab a receipt will load into, inside the click so pop-up blockers allow it.
 * `window.open(..., "noopener")` always returns null, which left an empty tab open on every
 * download and sent the admin page itself to the signed URL; the opener is cut by hand instead.
 */
export function openPendingReceiptWindow(openWindow: ReceiptWindowOpen = defaultOpenWindow) {
  const opened = openWindow("", "_blank");
  if (opened) opened.opener = null;
  return opened;
}

/** Sends the pending tab to the signed link, or the current page when no tab could be opened. */
export function showReceipt(
  url: string,
  pending: ReceiptWindowHandle | null,
  currentLocation: { href: string } = window.location,
) {
  if (pending) pending.location.href = url;
  else currentLocation.href = url;
}
