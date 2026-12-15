const listingFilters = ["all", "bb", "adult", "senior"] as const;
const listingGenders = ["all", "female", "male"] as const;
const listingNeutered = ["all", "yes", "no", "unknown"] as const;
const listingSuitability = ["all", "newbie", "experienced", "unknown"] as const;

type ListingFilter = (typeof listingFilters)[number];
type ListingGender = (typeof listingGenders)[number];
type ListingNeutered = (typeof listingNeutered)[number];
type ListingSuitability = (typeof listingSuitability)[number];

export type AnimalListingSearch = {
  page: number;
  filter: ListingFilter;
  gender: ListingGender;
  q: string;
  neutered: ListingNeutered;
  suitability: ListingSuitability;
};

export type AnimalDetailSearch = Partial<AnimalListingSearch>;

function record(input: unknown): Record<string, unknown> {
  return input && typeof input === "object" && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};
}

function oneOf<T extends readonly string[]>(value: unknown, allowed: T, fallback: T[number]) {
  return typeof value === "string" && allowed.includes(value) ? (value as T[number]) : fallback;
}

function positivePage(value: unknown) {
  const number = typeof value === "string" ? Number(value) : value;
  return typeof number === "number" && Number.isInteger(number) && number > 0 ? number : 1;
}

function searchTerm(value: unknown) {
  return typeof value === "string" ? value.trim().slice(0, 80) : "";
}

export function parseAnimalListingSearch(input: unknown): AnimalListingSearch {
  const value = record(input);
  return {
    page: positivePage(value.page),
    filter: oneOf(value.filter, listingFilters, "all"),
    gender: oneOf(value.gender, listingGenders, "all"),
    q: searchTerm(value.q),
    neutered: oneOf(value.neutered, listingNeutered, "all"),
    suitability: oneOf(value.suitability, listingSuitability, "all"),
  };
}

export function parseAnimalDetailSearch(input: unknown): AnimalDetailSearch {
  const value = record(input);
  const parsed: AnimalDetailSearch = {};
  if ("page" in value) parsed.page = positivePage(value.page);
  if ("filter" in value) parsed.filter = oneOf(value.filter, listingFilters, "all");
  if ("gender" in value) parsed.gender = oneOf(value.gender, listingGenders, "all");
  if ("q" in value) parsed.q = searchTerm(value.q);
  if ("neutered" in value) parsed.neutered = oneOf(value.neutered, listingNeutered, "all");
  if ("suitability" in value)
    parsed.suitability = oneOf(value.suitability, listingSuitability, "all");
  return parsed;
}

/** Compatibility object for tests and callers that only need a parse method. */
export const animalListingSearchSchema = { parse: parseAnimalListingSearch };
export const animalDetailSearchSchema = { parse: parseAnimalDetailSearch };
