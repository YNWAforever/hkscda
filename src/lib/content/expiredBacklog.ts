export type ExpiredBacklogItem = {
  entity_id: string;
  title: string;
  publication_state: string;
  content_class?: "unreviewed" | "verified" | "demo" | null;
  effective_until?: string | null;
};

export function oldestExpiredItem<T extends ExpiredBacklogItem>(items: T[]): T | null {
  return (
    [...items].sort(
      (left, right) =>
        (left.effective_until ?? "").localeCompare(right.effective_until ?? "") ||
        left.entity_id.localeCompare(right.entity_id),
    )[0] ?? null
  );
}

export function soonestScheduledItem<
  T extends {
    entity_id: string;
    effective_from?: string | null;
  },
>(items: T[]): T | null {
  return (
    [...items].sort(
      (left, right) =>
        (left.effective_from ?? "9999").localeCompare(right.effective_from ?? "9999") ||
        left.entity_id.localeCompare(right.entity_id),
    )[0] ?? null
  );
}

export function expiredVisibility(
  item: Pick<ExpiredBacklogItem, "publication_state" | "content_class">,
) {
  if (item.content_class === "demo") return "hidden" as const;
  if (item.publication_state === "published") return "published" as const;
  return "draft" as const;
}
