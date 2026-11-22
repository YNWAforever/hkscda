import { z } from "zod";
import type { PublicAdoptionAnimalPreference } from "./types";

export type StaffJointAdoption =
  | { kind: "invalid" }
  | { kind: "joint"; animalIds: readonly [string, string]; animalNames: readonly [string, string] };

const jointAdoptionSchema = z.object({
  animalIds: z.tuple([z.string().uuid(), z.string().uuid()]),
});

export function readJointAdoption(value: unknown) {
  const marker = jointAdoptionSchema.safeParse(value);
  if (!marker.success) return null;
  const [first, second] = marker.data.animalIds.map((id) => id.toLowerCase());
  if (first === second) return null;
  return { animalIds: [first, second] as const };
}

export function readStaffJointAdoption(
  preferences: Record<string, unknown> | null | undefined,
  savedPreferences: PublicAdoptionAnimalPreference[] | undefined,
  questionnaire: Record<string, unknown> | null | undefined,
): StaffJointAdoption | null {
  const hasCaseMarker = preferences && Object.hasOwn(preferences, "jointAdoption");
  const hasApplicationMarker = questionnaire && Object.hasOwn(questionnaire, "jointAdoption");
  if (!hasCaseMarker && !hasApplicationMarker) return null;
  const marker = readJointAdoption(preferences?.jointAdoption);
  const applicationMarker = readJointAdoption(questionnaire?.jointAdoption);
  if (
    !marker ||
    !applicationMarker ||
    marker.animalIds.some((id, index) => id !== applicationMarker.animalIds[index]) ||
    savedPreferences?.length !== 2
  )
    return { kind: "invalid" };

  const [first, second] = marker.animalIds.map((id, index) =>
    savedPreferences
      .find((entry) => entry.rank === index + 1 && entry.animalId?.toLowerCase() === id)
      ?.animalNameSnapshot.trim(),
  );
  if (!first || !second) return { kind: "invalid" };
  return { kind: "joint", ...marker, animalNames: [first, second] };
}
