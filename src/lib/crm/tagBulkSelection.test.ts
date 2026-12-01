import { expect, test } from "bun:test";
import { addSupporterSelection, collectMatchingSupporterIds } from "./tagBulkSelection";

test("adding a row or page counts unique supporters and preserves the selection on overflow", () => {
  const selected = Array.from({ length: 999 }, (_, i) => `id-${i}`);
  const full = addSupporterSelection(selected, ["id-0", "last", "last"]);
  expect(full).toEqual([...selected, "last"]);
  expect(addSupporterSelection(full!, ["one more"])).toBeNull();
  expect(addSupporterSelection(selected, ["one more", "another"])).toBeNull();
  expect(selected).toHaveLength(999);
  expect(full).toHaveLength(1000);
});

test("bulk selection freezes exactly the visible 25 or all 1000 matches", async () => {
  const fetchPage = async (page: number) => ({
    total: 1000,
    supporters: Array.from({ length: 100 }, (_, index) => ({
      id: "id-" + ((page - 1) * 100 + index),
    })),
  });
  const onePage = await collectMatchingSupporterIds(25, async () => ({
    total: 25,
    supporters: Array.from({ length: 25 }, (_, index) => ({ id: "page-" + index })),
  }));
  expect(onePage).toHaveLength(25);
  expect(await collectMatchingSupporterIds(1000, fetchPage)).toHaveLength(1000);
  await expect(collectMatchingSupporterIds(1001, fetchPage)).rejects.toThrow();
  await expect(
    collectMatchingSupporterIds(1000, async (page) => ({
      total: page === 2 ? 999 : 1000,
      supporters: Array.from({ length: 100 }, (_, index) => ({
        id: "id-" + ((page - 1) * 100 + index),
      })),
    })),
  ).rejects.toThrow();
});
