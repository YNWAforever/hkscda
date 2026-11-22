import type { Animal } from "../../types/animal";
import { isPublicAnimalId } from "../animals/publicAnimal";

export const animalStoryAnchor = "rescue-and-adoption";

export type AnimalStoryCard = { slug: string; title: string; summary: string };
export type StoryAnimalLink = { name: string; href: string; sponsorship: boolean };

type AnimalRoute = { id: string; type: "cat" | "dog" | "sponsor" };

export function parseAnimalRoute(href: string | null): AnimalRoute | null {
  const match = href?.match(
    /^\/(?:animals\/(cat|dog)|sponsors)\/([^/#?]+)\/?(?:#rescue-and-adoption)?$/,
  );
  if (!match || !isPublicAnimalId(match[2])) return null;
  const type = match[1] === "cat" || match[1] === "dog" ? match[1] : "sponsor";
  return { id: match[2], type };
}

export function storyAnimalLink(
  animal: Pick<Animal, "id" | "type" | "name" | "adoption_eligible" | "sponsorship_eligible">,
  preferSponsorship: boolean,
): StoryAnimalLink | null {
  const sponsorship = Boolean(
    animal.sponsorship_eligible && (preferSponsorship || !animal.adoption_eligible),
  );
  if (!sponsorship && !animal.adoption_eligible) return null;
  const path = sponsorship ? `/sponsors/${animal.id}` : `/animals/${animal.type}/${animal.id}`;
  return { name: animal.name, href: `${path}#${animalStoryAnchor}`, sponsorship };
}
