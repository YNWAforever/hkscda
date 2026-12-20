export type FocusQueueLinks = {
  focusHref: string;
  filteredHref: string;
};

function withoutLeadingQuestion(search: string) {
  return search.startsWith("?") ? search.slice(1) : search;
}

/**
 * Builds the two links used by focus flows. `filteredHref` keeps every filter, sort, page and
 * saved-view parameter and removes only the focus switch (`backlog`); `focusHref` keeps the full
 * focus queue URL. Hash fragments, such as `#media-repairs`, are preserved.
 */
export function focusQueueLinks(pathname: string, search: string, hash = ""): FocusQueueLinks {
  const focusParams = new URLSearchParams(withoutLeadingQuestion(search));
  const filteredParams = new URLSearchParams(focusParams);
  filteredParams.delete("backlog");
  const focusQuery = focusParams.toString();
  const filteredQuery = filteredParams.toString();
  return {
    focusHref: pathname + (focusQuery ? `?${focusQuery}` : "") + hash,
    filteredHref: pathname + (filteredQuery ? `?${filteredQuery}` : "") + hash,
  };
}

/** Reads the current location when available, with deterministic fallbacks for tests and SSR. */
export function currentFocusQueueLinks(fallback: {
  pathname: string;
  search?: string;
  hash?: string;
}): FocusQueueLinks {
  if (typeof window === "undefined")
    return focusQueueLinks(fallback.pathname, fallback.search ?? "", fallback.hash ?? "");
  return focusQueueLinks(window.location.pathname, window.location.search, window.location.hash);
}

export function hrefWithQuery(
  pathname: string,
  search: string,
  updates: Record<string, string | number | boolean | null | undefined> = {},
): string {
  const params = new URLSearchParams(withoutLeadingQuestion(search));
  for (const [key, value] of Object.entries(updates)) {
    if (value === null || value === undefined) params.delete(key);
    else params.set(key, String(value));
  }
  const query = params.toString();
  return pathname + (query ? `?${query}` : "");
}
