import { expect, mock, test } from "bun:test";

import type { Animal } from "../../types/animal";
import {
  adoptionEntrySearchSchema,
  initialLinkedAdoptionSelection,
  loadAdoptionEntry,
  type LinkedAdoptionCandidate,
} from "./applicationEntry";

import { jointAdoptionAnimalIds } from "./jointAdoption";

const animal: Animal = {
  id: "f00bc5d8-5fb4-4749-b9e8-dd51ff7f94be",
  type: "dog",
  name: "雪寶",
  name_en: null,
  gender: "male",
  age: "9歲",
  age_en: null,
  description: null,
  description_en: null,
  notes: null,
  notes_en: null,
  status: "available",
  image_url: null,
  created_at: "2026-01-01",
  updated_at: "2026-01-01",
};
const candidate: LinkedAdoptionCandidate = {
  id: animal.id,
  name: animal.name,
  imageUrl: animal.image_url,
  animalType: "dog",
  intent: "adoption",
};

test("resolves a generated animal link by ID and species, using the published name", async () => {
  const read = mock(async () => animal);
  const search = adoptionEntrySearchSchema.parse({
    animalId: animal.id,
    animalName: "another name",
    type: "dog",
  });
  expect(await loadAdoptionEntry(search, read)).toEqual({ kind: "linked", candidate });
  expect(read).toHaveBeenCalledWith({ id: animal.id, type: "dog" });
});

test("handles malformed, stale and wrong-species links without replacing the shortlist", async () => {
  const read = mock(async () => null);
  expect(await loadAdoptionEntry({}, read)).toEqual({ kind: "shortlist" });
  expect(await loadAdoptionEntry({ animalId: "bad-id", type: "dog" }, read)).toEqual({
    kind: "unavailable",
    species: "dog",
  });
  expect(read).not.toHaveBeenCalled();
  expect(await loadAdoptionEntry({ animalId: animal.id, type: "dog" }, read)).toEqual({
    kind: "unavailable",
    species: "dog",
  });
  expect(await loadAdoptionEntry({ animalId: animal.id, type: "cat" }, async () => animal)).toEqual(
    {
      kind: "unavailable",
      species: "cat",
    },
  );
  expect(
    await loadAdoptionEntry({ animalId: animal.id, type: "dog" }, async () => {
      throw new Error("unavailable");
    }),
  ).toEqual({ kind: "error", species: "dog" });
});

test("resolves both pair members for either named entry and the generic shortlist", async () => {
  const [moon, star] = jointAdoptionAnimalIds;
  const read: Parameters<typeof loadAdoptionEntry>[1] = async ({ id }) => ({
    ...animal,
    id,
    type: "cat",
    name: id === moon ? "追月" : "追星",
  });
  for (const search of [
    { animalId: moon, type: "cat" as const },
    { animalId: star, type: "cat" as const },
    {},
  ]) {
    const entry = await loadAdoptionEntry(search, read, { includeShortlistPair: true });
    expect("jointPair" in entry && entry.jointPair?.map((cat) => cat.name)).toEqual([
      "追月",
      "追星",
    ]);
  }
  const missingPartner = await loadAdoptionEntry({ animalId: moon, type: "cat" }, (request) =>
    request.id === star ? Promise.resolve(null) : read(request),
  );
  expect(missingPartner.kind).toBe("linked");
  expect("jointPair" in missingPartner).toBe(false);
});

test("preserves a matching full shortlist and requires choice when the first candidate differs", () => {
  const linked = { ...candidate, rank: 1 };
  const second = { ...linked, id: "another-2", rank: 2 };
  const third = { ...linked, id: "another-3", rank: 3 };
  expect(initialLinkedAdoptionSelection(candidate, [])).toBe("linked");
  expect(initialLinkedAdoptionSelection(candidate, [linked, second, third])).toBe("shortlist");
  expect(initialLinkedAdoptionSelection(candidate, [second, linked, third])).toBe("choice");
  expect(
    initialLinkedAdoptionSelection(candidate, [second, third, { ...third, id: "another-4" }]),
  ).toBe("choice");
});
