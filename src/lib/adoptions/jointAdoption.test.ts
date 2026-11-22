import { expect, test } from "bun:test";
import { readStaffJointAdoption } from "./jointAdoption";
import type { PublicAdoptionAnimalPreference } from "./types";

const first = "11111111-2222-4333-8444-555555555555";
const second = "22222222-2222-4333-8444-555555555555";
const marker = { jointAdoption: { animalIds: [first, second] } };
const rows: PublicAdoptionAnimalPreference[] = [
  { id: "one", rank: 1, animalId: first, animalNameSnapshot: "Mochi", animalTypeSnapshot: "cat" },
  { id: "two", rank: 2, animalId: second, animalNameSnapshot: "Luna", animalTypeSnapshot: "cat" },
];

test("ordinary ranked applications keep the single-match flow", () => {
  expect(readStaffJointAdoption({}, rows, {})).toBeNull();
});

test("validates both markers against the actual ranked IDs and reads the saved names", () => {
  expect(readStaffJointAdoption(marker, [rows[1], rows[0]], marker)).toEqual({
    kind: "joint",
    animalIds: [first, second],
    animalNames: ["Mochi", "Luna"],
  });
  expect(readStaffJointAdoption({}, rows, marker)).toEqual({ kind: "invalid" });
  expect(readStaffJointAdoption(marker, rows, {})).toEqual({ kind: "invalid" });
  expect(
    readStaffJointAdoption(marker, rows, { jointAdoption: { animalIds: [second, first] } }),
  ).toEqual({ kind: "invalid" });
  expect(readStaffJointAdoption(marker, [rows[0]], marker)).toEqual({ kind: "invalid" });
  expect(
    readStaffJointAdoption({ jointAdoption: { animalIds: [first, first] } }, rows, marker),
  ).toEqual({ kind: "invalid" });
});
