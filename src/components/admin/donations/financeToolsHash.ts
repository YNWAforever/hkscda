/**
 * Anchors inside the collapsed reconcile and import tools on the payments page. A deep link to
 * one of them (the task overview links to `#delivery-jobs`) opens the tools so the target is
 * visible.
 */
export const FINANCE_TOOL_ANCHORS: readonly string[] = ["delivery-jobs"];

/** Whether a location hash points at something inside the finance tools. */
export function hashOpensFinanceTools(hash: string): boolean {
  return FINANCE_TOOL_ANCHORS.includes(hash.replace(/^#/, ""));
}
