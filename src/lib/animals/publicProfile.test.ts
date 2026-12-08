import { expect, test } from "bun:test";
import type { Animal } from "../../types/animal";
import { parsePublicAnimalProfile, projectPublicAnimal } from "./publicProfile";

const animal: Animal = {
  id: "a",
  type: "cat",
  name: "Cat",
  name_en: null,
  gender: "female",
  age: "不詳",
  age_en: null,
  description: null,
  description_en: null,
  notes: "Internal contact",
  notes_en: "private",
  status: "available",
  image_url: null,
  created_at: "2026-01-01",
  updated_at: "2026-01-01",
};
test("public profile excludes private keys and rejects invalid fields independently", () => {
  const profile = parsePublicAnimalProfile({
    code: " C807 ",
    birthday: "2024-02-30",
    neutered: "null",
    suitability: "newbie",
    remarks: "private",
    personality: "<script>private</script>",
    health: "Contact test@example.com",
    story: "A verified rescue story",
    recordDate: "2026-09-07",
  });
  expect(profile).toEqual({
    code: "C807",
    birthday: null,
    neutered: null,
    suitability: "newbie",
    personality: null,
    health: null,
    sponsorUse: null,
    recentProgress: null,
    story: "A verified rescue story",
    recordDate: "2026-09-07",
  });
});
test("public projection carries the staff-chosen square crop", () => {
  const result = projectPublicAnimal({
    ...animal,
    image_url: "https://example.test/cat.jpg",
    image_focal_x: 20,
    image_focal_y: 80,
  });
  expect(result.image_focal_x).toBe(20);
  expect(result.image_focal_y).toBe(80);
  expect(
    projectPublicAnimal({ ...animal, image_url: "https://example.test/cat.jpg" }),
  ).toMatchObject({ image_focal_x: 50, image_focal_y: 50 });
});

test("pre-migration animals keep their age and lose internal notes", () => {
  const result = projectPublicAnimal({
    ...animal,
    age: "2 歲",
    private_marker: "secret",
  } as Animal);
  expect(result.age).toBe("2 歲");
  expect(result.notes).toBeNull();
  expect(result.notes_en).toBeNull();
  expect(result).not.toHaveProperty("private_marker");
  expect(result.public_profile?.neutered).toBeNull();
});
test("age uses Hong Kong day with an injected clock, and preserves false neutering", () => {
  const result = projectPublicAnimal(
    {
      ...animal,
      public_profile: parsePublicAnimalProfile({ birthday: "2025-09-07", neutered: false }),
    },
    () => new Date("2026-09-06T17:00:00Z"),
  );
  expect(result.age).toBe("1 歲");
  // The public projection now carries the canonical English age too, so an English consumer
  // shows the same fact instead of a stale manually entered column.
  expect(result.age_en).toBe("1 year old");
  expect(result.public_profile?.neutered).toBe(false);
});
test("young animals retain completed months and future birthdays never create negative age", () => {
  const now = () => new Date("2026-09-07T00:00:00Z");
  expect(
    projectPublicAnimal(
      { ...animal, public_profile: parsePublicAnimalProfile({ birthday: "2026-06-08" }) },
      now,
    ).age,
  ).toBe("2 個月");
  const result = projectPublicAnimal(
    { ...animal, public_profile: parsePublicAnimalProfile({ birthday: "2027-01-01" }) },
    now,
  );
  expect(result.age).toBe("不詳");
  expect(result.public_profile?.birthday).toBeNull();
});
test("manual ages are shown as recorded when no birthday is set", () => {
  const result = projectPublicAnimal(
    { ...animal, age: "約 2 歲", age_en: "about 2 years" },
    () => new Date("2026-09-07T00:00:00Z"),
  );
  expect(result.age).toBe("約 2 歲");
  expect(result.age_en).toBe("about 2 years");
});
test("contact identifiers and oversized text never leave the public projection", () => {
  expect(
    parsePublicAnimalProfile({ health: "Call 9123 4567", story: "x".repeat(8001) }).health,
  ).toBeNull();
  expect(parsePublicAnimalProfile({ story: "x".repeat(8001) }).story).toBeNull();
});

test("optional sponsor use and recent progress survive only when public-safe", () => {
  const profile = parsePublicAnimalProfile({
    sponsorUse: "獸醫檢查及糧食",
    recentProgress: "本月體重穩定",
    health: "需要定期覆診",
  });
  expect(profile.sponsorUse).toBe("獸醫檢查及糧食");
  expect(profile.recentProgress).toBe("本月體重穩定");
  expect(
    parsePublicAnimalProfile({
      sponsorUse: "聯絡 test@example.com",
      recentProgress: "x".repeat(2001),
    }).sponsorUse,
  ).toBeNull();
  expect(parsePublicAnimalProfile({ recentProgress: "x".repeat(2001) }).recentProgress).toBeNull();
});
