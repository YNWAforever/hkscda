const COLLAPSE_KEY = "hkscda-admin-sidebar-collapsed";

/** The stored sidebar choice; expanded when there is none, or storage cannot be read. */
export function readCollapsed(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}

/** Keeps the sidebar choice for the next page; storage that cannot be written is ignored. */
export function writeCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(COLLAPSE_KEY, collapsed ? "1" : "0");
  } catch {
    // The choice still holds until the next page.
  }
}
