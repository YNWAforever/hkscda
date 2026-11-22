// The two published profiles explicitly require adoption together. Keep the
// relationship here and resolve their public names and eligibility on each entry.
export const jointAdoptionAnimalIds = [
  "b1e8b939-9639-5832-9441-2b8d6be6035c",
  "889506fb-2d6a-5ff7-9771-9da48f7d8e05",
] as const;

export function jointAdoptionPartnerId(animalId: string): string | undefined {
  const [first, second] = jointAdoptionAnimalIds;
  const id = animalId.toLowerCase();
  if (id === first) return second;
  if (id === second) return first;
}
