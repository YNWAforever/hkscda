import { animalStoryTypes, rescuePublicStatuses } from "./types";

export type PublicStorySearch = {
  animalType?: (typeof animalStoryTypes)[number];
  publicStatus?: (typeof rescuePublicStatuses)[number];
  rescueRegion?: string;
};

function record(input: unknown): Record<string, unknown> {
  return input && typeof input === "object" && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};
}

export function parsePublicStorySearch(input: unknown): PublicStorySearch {
  const value = record(input);
  const result: PublicStorySearch = {};
  if ("animalType" in value) {
    result.animalType = animalStoryTypes.find((type) => type === value.animalType);
  }
  if ("publicStatus" in value) {
    result.publicStatus = rescuePublicStatuses.find((status) => status === value.publicStatus);
  }
  if ("rescueRegion" in value) {
    const region = typeof value.rescueRegion === "string" ? value.rescueRegion.trim() : "";
    result.rescueRegion = region.length > 0 && region.length <= 80 ? region : undefined;
  }
  return result;
}
