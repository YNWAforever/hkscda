import { expect, test } from "bun:test";

import {
  advanceRecordListSelection,
  clearRecordList,
  clearRecordListSelections,
  readRecordListReturn,
  recordLinkFromList,
  recordListHref,
  rememberRecordListSelection,
  verifiedRecordListActor,
} from "./recordListContext";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    get length() {
      return values.size;
    },
    key(index: number) {
      return [...values.keys()][index] ?? null;
    },
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    removeItem(key: string) {
      values.delete(key);
    },
  };
}

const key = "content" as const;
const listHref = "/admin/content?status=draft&page=2";

test("remembers the filtered list and resolves the next record", () => {
  const storage = memoryStorage();
  expect(
    rememberRecordListSelection(key, "actor-a", listHref, ["one", "two", "three"], "one", storage),
  ).toBe(true);
  expect(readRecordListReturn(key, "actor-a", "one", listHref, storage)).toEqual({
    href: listHref,
    nextId: "two",
  });
  expect(readRecordListReturn(key, "actor-a", "two", listHref, storage)).toBeNull();
  expect(advanceRecordListSelection(key, "actor-a", "one", "two", storage)).toBe(true);
  expect(readRecordListReturn(key, "actor-a", "two", listHref, storage)).toEqual({
    href: listHref,
    nextId: "three",
  });
});

test("a record outside the remembered list or a different actor sees no next item", () => {
  const storage = memoryStorage();
  rememberRecordListSelection(key, "actor-a", listHref, ["one", "two"], "one", storage);
  expect(readRecordListReturn(key, "actor-a", "different", listHref, storage)).toBeNull();
  expect(readRecordListReturn(key, "actor-b", "one", listHref, storage)).toBeNull();
  expect(readRecordListReturn(key, null, "one", listHref, storage)).toBeNull();
});

test("the stored list must match the editor's exact canonical origin context", () => {
  const storage = memoryStorage();
  rememberRecordListSelection(key, "actor-a", listHref, ["one", "two"], "one", storage);
  expect(readRecordListReturn(key, "actor-a", "one", "/admin/content?page=2", storage)).toBeNull();
  expect(
    readRecordListReturn(key, "actor-a", "one", "/admin/content?page=2&status=draft", storage),
  ).toEqual({ href: listHref, nextId: "two" });
});

test("only the relevant list origin and safe pagination survive canonicalization", () => {
  expect(
    recordListHref(
      "content",
      "/admin/content?page=999999&pageSize=500&redirect=https://elsewhere.example&status=draft&status=published",
    ),
  ).toBe("/admin/content");
  expect(
    recordListHref(
      "content",
      "/admin/content?page=999999&pageSize=500&redirect=https://elsewhere.example&status=draft",
    ),
  ).toBe("/admin/content?status=draft");
  expect(recordListHref("content", "/admin/content?page=2&extra=1#section")).toBe(
    "/admin/content?page=2",
  );
  expect(recordListHref("content", "https://elsewhere.example/admin/content")).toBeNull();
  expect(recordListHref("content", "/admin/animals/one/edit")).toBeNull();
  expect(recordListHref("supporters", "/admin/supporters?role=donor&page=3")).toBe(
    "/admin/supporters?role=donor&page=3",
  );
  expect(
    recordListHref(
      "animals",
      "/admin?section=cat&archived=false&missingPhoto=true&page=2&unexpected=1",
    ),
  ).toBe("/admin?section=cat&missingPhoto=true&page=2");
});

test("empty or invalid selections clear the remembered context", () => {
  const storage = memoryStorage();
  rememberRecordListSelection(key, "actor-a", listHref, ["one"], "one", storage);
  rememberRecordListSelection(key, "actor-a", listHref, [], "one", storage);
  expect(readRecordListReturn(key, "actor-a", "one", listHref, storage)).toBeNull();
  rememberRecordListSelection(
    key,
    "actor-a",
    "https://elsewhere.example/admin/content",
    ["one"],
    "one",
    storage,
  );
  expect(readRecordListReturn(key, "actor-a", "one", listHref, storage)).toBeNull();
  rememberRecordListSelection(key, "actor-a", listHref, ["one"], "one", storage);
  clearRecordList(key, "actor-a", storage);
  expect(readRecordListReturn(key, "actor-a", "one", listHref, storage)).toBeNull();
});

test("clearing selections removes every actor's remembered list", () => {
  const storage = memoryStorage();
  rememberRecordListSelection(key, "actor-a", listHref, ["one", "two"], "one", storage);
  rememberRecordListSelection(
    "supporters",
    "actor-b",
    "/admin/supporters?page=2",
    ["one"],
    "one",
    storage,
  );
  clearRecordListSelections(storage);
  expect(readRecordListReturn(key, "actor-a", "one", listHref, storage)).toBeNull();
  expect(
    readRecordListReturn("supporters", "actor-b", "one", "/admin/supporters?page=2", storage),
  ).toBeNull();
});

test("only an active verified actor can own a remembered list", () => {
  expect(verifiedRecordListActor({ admin: { authUserId: "a1", status: "active" } })).toBe("a1");
  expect(verifiedRecordListActor({ admin: { authUserId: "a1", status: "disabled" } })).toBeNull();
  expect(
    verifiedRecordListActor({ admin: { authUserId: "a1", status: "active" } }, "a2"),
  ).toBeNull();
  expect(verifiedRecordListActor(undefined)).toBeNull();
});

test("record links keep the list query but replace the record path", () => {
  expect(
    recordLinkFromList("/admin/supporters?role=donor&page=2", "/admin/supporters/next-id"),
  ).toBe("/admin/supporters/next-id?role=donor&page=2");
  expect(
    recordLinkFromList("https://elsewhere.example/admin?x=1", "/admin/supporters/next-id"),
  ).toBe("/admin/supporters/next-id");
});
