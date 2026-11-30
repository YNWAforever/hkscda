export const MAX_SELECTED_SUPPORTERS = 1000;

/** Reject the whole addition if it would exceed the limit shared by the bulk actions. */
export function addSupporterSelection(current: string[], additions: string[]): string[] | null {
  const next = [...new Set([...current, ...additions])];
  return next.length <= MAX_SELECTED_SUPPORTERS ? next : null;
}

type SupporterPage = { total: number; supporters: Array<{ id: string }> };

export async function collectMatchingSupporterIds(
  expectedTotal: number,
  fetchPage: (page: number, pageSize: number) => Promise<SupporterPage>,
  pageSize = 100,
): Promise<string[]> {
  if (
    !Number.isInteger(expectedTotal) ||
    expectedTotal < 1 ||
    expectedTotal > MAX_SELECTED_SUPPORTERS
  ) {
    throw new Error("Bulk selection must contain 1 to 1000 supporters");
  }
  const ids: string[] = [];
  for (let page = 1; ids.length < expectedTotal; page += 1) {
    const result = await fetchPage(page, pageSize);
    const remaining = expectedTotal - ids.length;
    if (
      result.total !== expectedTotal ||
      result.supporters.length === 0 ||
      result.supporters.length > Math.min(pageSize, remaining)
    ) {
      throw new Error("Supporter list changed during bulk selection");
    }
    ids.push(...result.supporters.map((supporter) => supporter.id));
  }
  if (new Set(ids).size !== expectedTotal) {
    throw new Error("Supporter list changed during bulk selection");
  }
  return ids;
}
