import { describe, expect, test } from "bun:test";

import {
  clearSavedFilter,
  readSavedFilter,
  writeSavedFilter,
  type SavedFilterStorage,
} from "./savedFilters";

function memoryStorage(): SavedFilterStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
}

describe("saved filters", () => {
  test("stores one preset per actor and screen", () => {
    const storage = memoryStorage();
    expect(writeSavedFilter("content", "a1", "status=draft", storage)).toBe(true);
    expect(readSavedFilter("content", "a1", storage)).toBe("status=draft");
    expect(readSavedFilter("content", "a2", storage)).toBeNull();
    expect(readSavedFilter("animals", "a1", storage)).toBeNull();
  });

  test("clears only the selected preset", () => {
    const storage = memoryStorage();
    writeSavedFilter("content", "a1", "status=draft", storage);
    writeSavedFilter("payments", "a1", "pstatus=pending", storage);
    expect(clearSavedFilter("content", "a1", storage)).toBe(true);
    expect(readSavedFilter("content", "a1", storage)).toBeNull();
    expect(readSavedFilter("payments", "a1", storage)).toBe("pstatus=pending");
  });

  test("rejects empty, oversized and unavailable-storage writes safely", () => {
    const storage = memoryStorage();
    expect(writeSavedFilter("content", "a1", "", storage)).toBe(false);
    expect(writeSavedFilter("content", "a1", "x".repeat(4001), storage)).toBe(false);
    expect(writeSavedFilter("content", "", "status=draft", storage)).toBe(false);
    const blocked: SavedFilterStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readSavedFilter("content", "a1", blocked)).toBeNull();
    expect(writeSavedFilter("content", "a1", "status=draft", blocked)).toBe(false);
    expect(clearSavedFilter("content", "a1", blocked)).toBe(false);
  });

  test("strips free-text search and record identifiers from stored presets", () => {
    const storage = memoryStorage();
    expect(
      writeSavedFilter(
        "animals-cat",
        "a1",
        "status=available&q=private&id=00000000-0000-4000-8000-000000000001",
        storage,
      ),
    ).toBe(true);
    expect(readSavedFilter("animals-cat", "a1", storage)).toBe("status=available");
    expect(writeSavedFilter("content", "a1", "q=private", storage)).toBe(false);
  });
});
