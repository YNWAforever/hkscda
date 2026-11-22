import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import {
  SHORTLIST_STORAGE_KEY,
  addShortlistItem,
  parseShortlist,
  removeIntentItems,
  removeShortlistItem,
  reorderAdoptionItems,
  updateStoredShortlist,
  type ShortlistItem,
  type ShortlistUpdate,
} from "../../lib/publicAdoption/shortlist";
import { ShortlistContext, type ShortlistContextValue } from "./ShortlistContext";

const STORAGE_WARNING = "瀏覽器未能儲存清單；本次瀏覽仍可繼續選擇。";

export function ShortlistProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ShortlistItem[]>([]);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [persistenceWarning, setPersistenceWarning] = useState<string | null>(null);
  const currentItems = useRef<ShortlistItem[]>([]);
  const storage = useRef<Storage | null>(null);

  const publish = useCallback((next: ShortlistItem[]) => {
    currentItems.current = next;
    setItems(next);
  }, []);

  useEffect(() => {
    function refresh() {
      if (!storage.current) return;
      try {
        publish(parseShortlist(storage.current.getItem(SHORTLIST_STORAGE_KEY)));
      } catch {
        storage.current = null;
        setPersistenceWarning(STORAGE_WARNING);
      }
    }

    function onStorage(event: StorageEvent) {
      if (
        event.storageArea === storage.current &&
        (event.key === SHORTLIST_STORAGE_KEY || event.key === null)
      ) {
        refresh();
      }
    }

    try {
      storage.current = window.localStorage;
      window.addEventListener("storage", onStorage);
      refresh();
    } catch {
      setPersistenceWarning(STORAGE_WARNING);
    } finally {
      setReady(true);
    }
    return () => window.removeEventListener("storage", onStorage);
  }, [publish]);

  const update = useCallback(
    (mutate: ShortlistUpdate) => {
      function commit() {
        const current = currentItems.current;
        const result = storage.current
          ? updateStoredShortlist(storage.current, current, mutate)
          : { ...mutate(current), persisted: false };
        if (!result.persisted) {
          storage.current = null;
          setPersistenceWarning(STORAGE_WARNING);
        }
        publish(result.items);
        setMessage(result.message);
      }

      // The lock serializes a read and write when two tabs edit at the same time.
      const locks = navigator.locks;
      if (locks && storage.current) void locks.request(SHORTLIST_STORAGE_KEY, commit).catch(commit);
      else commit();
    },
    [publish],
  );

  const value = useMemo<ShortlistContextValue>(
    () => ({
      items,
      ready,
      persistenceWarning,
      message,
      addItem(input) {
        update((current) => addShortlistItem(current, input));
      },
      removeItem(animalId) {
        update((current) => ({ items: removeShortlistItem(current, animalId), message: null }));
      },
      clearMessage() {
        setMessage(null);
      },
      clear() {
        update(() => ({ items: [], message: null }));
      },
      clearIntent(intent, animalIds) {
        update((current) => ({
          items: removeIntentItems(current, intent, animalIds),
          message: null,
        }));
      },
      reorderAdoptions(animalIds) {
        update((current) => ({ items: reorderAdoptionItems(current, animalIds), message: null }));
      },
      findItem(animalId) {
        return items.find((item) => item.id === animalId);
      },
    }),
    [items, message, persistenceWarning, ready, update],
  );

  return <ShortlistContext.Provider value={value}>{children}</ShortlistContext.Provider>;
}
