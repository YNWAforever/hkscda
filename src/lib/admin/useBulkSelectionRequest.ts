import { useLayoutEffect, useRef, useState } from "react";

/** Collect across pages of the current filter. Changing filters or leaving the list cancels the read. */
export function useBulkSelectionRequest(filterKey: string) {
  const active = useRef<AbortController | null>(null);
  const [selectionBusy, setBusy] = useState(false);

  useLayoutEffect(() => {
    setBusy(false);
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [filterKey]);

  async function collectSelection(
    load: (signal: AbortSignal) => Promise<string[]>,
    onSelected: (ids: string[]) => void,
    onError: (cause: unknown) => void,
  ) {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setBusy(true);
    try {
      const ids = await load(request.signal);
      if (!request.signal.aborted) onSelected(ids);
    } catch (cause) {
      if (!request.signal.aborted) onError(cause);
    } finally {
      if (active.current === request) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  return { selectionBusy, collectSelection };
}
