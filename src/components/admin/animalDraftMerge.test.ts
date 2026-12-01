import { expect, test } from "bun:test";
import { chooseDraftValue, mergeAnimalDraft } from "./animalDraftMerge";

test("combines edits to separate fields, including fields within the public profile", () => {
  const base = { name: "A", public_profile: { story: "Initial", health: "Initial" }, gallery: [] };
  const local = {
    ...base,
    name: "B",
    public_profile: { ...base.public_profile, health: "New care" },
  };
  const remote = { ...base, public_profile: { ...base.public_profile, story: "Second editor" } };
  expect(mergeAnimalDraft(base, local, remote)).toEqual({
    merged: { ...local, public_profile: { health: "New care", story: "Second editor" } },
    conflicts: [],
  });
});

test("requires an explicit choice between deleting and changing the same fact", () => {
  const base = { public_profile: { story: "Initial" } },
    local = { public_profile: {} },
    remote = { public_profile: { story: "New" } };
  const { merged, conflicts } = mergeAnimalDraft(base, local, remote);
  expect(conflicts).toEqual([{ key: "public_profile.story", local: undefined, remote: "New" }]);
  expect(chooseDraftValue(merged, conflicts[0].key, conflicts[0].remote)).toEqual(remote);
  expect(chooseDraftValue(merged, conflicts[0].key, undefined)).toEqual(local);
});

test("treats a gallery as an ordered set and ignores jsonb object key ordering", () => {
  const base = { gallery: [{ id: "1", alt_zh: "A" }] },
    local = { gallery: [{ alt_zh: "A", id: "1" }] },
    remote = { gallery: [{ id: "2", alt_zh: "B" }] };
  expect(mergeAnimalDraft(base, local, remote)).toEqual({ merged: remote, conflicts: [] });
  expect(mergeAnimalDraft(base, { gallery: [] }, remote).conflicts).toHaveLength(1);
});
