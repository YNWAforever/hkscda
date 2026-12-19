import { useEffect, useState } from "react";

import type { AdminRole } from "../../lib/admin/access";
import { PINNED_VIEWS_EVENT, readPinnedViews, type PinnedView } from "./savedViewCatalog";

export function usePinnedViews(
  role: AdminRole | null | undefined,
  actorId: string | null | undefined,
) {
  const [views, setViews] = useState<PinnedView[]>([]);
  useEffect(() => {
    if (!role || !actorId) {
      setViews([]);
      return;
    }
    const refresh = () => setViews(readPinnedViews(role, actorId));
    refresh();
    window.addEventListener(PINNED_VIEWS_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(PINNED_VIEWS_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [actorId, role]);
  return views;
}
