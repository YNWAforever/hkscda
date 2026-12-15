import { createServerFn } from "@tanstack/react-start";

const listingAgeFilters = ["all", "bb", "adult", "senior"] as const;
const listingGenderFilters = ["all", "male", "female"] as const;
const listingNeuteredFilters = ["all", "yes", "no", "unknown"] as const;
const listingSuitabilityFilters = ["all", "newbie", "experienced", "unknown"] as const;

function inputRecord(input: unknown) {
  return input && typeof input === "object" && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};
}

function enumValue<T extends readonly string[]>(value: unknown, allowed: T, label: string) {
  if (typeof value !== "string" || !allowed.includes(value)) throw new Error(`Invalid ${label}`);
  return value as T[number];
}

function positiveInteger(value: unknown, maximum: number, label: string) {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0 || value > maximum)
    throw new Error(`Invalid ${label}`);
  return value;
}

function publicAnimalListingInput(input: unknown) {
  const value = inputRecord(input);
  const query = typeof value.q === "string" ? value.q.trim() : "";
  if (query.length > 80) throw new Error("Invalid listing query");
  return {
    type: enumValue(value.type, ["cat", "dog"] as const, "animal type"),
    ageFilter: enumValue(value.ageFilter, listingAgeFilters, "age filter"),
    genderFilter: enumValue(value.genderFilter, listingGenderFilters, "gender filter"),
    withPhoto: value.withPhoto === true,
    q: query,
    neutered:
      value.neutered === undefined
        ? ("all" as const)
        : enumValue(value.neutered, listingNeuteredFilters, "neutered filter"),
    suitability:
      value.suitability === undefined
        ? ("all" as const)
        : enumValue(value.suitability, listingSuitabilityFilters, "suitability filter"),
    page: positiveInteger(value.page, Number.MAX_SAFE_INTEGER, "page"),
    pageSize: positiveInteger(value.pageSize, 48, "page size"),
  };
}

/** Uses the bounded SQL page reader under the existing anonymous RLS policy. */
export const getPublicAnimalListing = createServerFn({ method: "GET" })
  .inputValidator(publicAnimalListingInput)
  .handler(async ({ data }) => {
    const { listPublicAnimals } = await import("./publicListing.server");
    const page = await listPublicAnimals({
      purpose: "adoption",
      species: data.type,
      query: data.q,
      hasPhoto: data.withPhoto,
      ageBand: data.ageFilter,
      gender: data.genderFilter,
      neutered: data.neutered,
      suitability: data.suitability,
      sort: "newest",
      page: data.page,
      pageSize: data.pageSize,
    });
    return {
      animals: page.items,
      total: page.total,
      page: page.page,
      pageSize: data.pageSize,
      totalPages: Math.ceil(page.total / data.pageSize),
    };
  });

function publicSponsorListingInput(input: unknown) {
  const value = inputRecord(input);
  return {
    ageFilter: enumValue(value.ageFilter, listingAgeFilters, "age filter"),
    page: positiveInteger(value.page, Number.MAX_SAFE_INTEGER, "page"),
    pageSize: positiveInteger(value.pageSize, 48, "page size"),
  };
}

/**
 * Sponsor animals through the same projection as the species listings. The
 * previous /sponsors query paginated with range() and no order(), so the same
 * animal could appear on two pages or on none - the defect recorded as G-01 for
 * the cat and dog listings, present here too. Sponsors declare no gender filter,
 * so the projection is asked for all genders.
 */
export const getPublicSponsorListing = createServerFn({ method: "GET" })
  .inputValidator(publicSponsorListingInput)
  .handler(async ({ data }) => {
    const { listPublicAnimals } = await import("./publicListing.server");
    const page = await listPublicAnimals({
      purpose: "sponsorship",
      ageBand: data.ageFilter,
      gender: "all",
      sort: "newest",
      page: data.page,
      pageSize: data.pageSize,
    });
    return {
      animals: page.items,
      total: page.total,
      page: page.page,
      pageSize: data.pageSize,
      totalPages: Math.ceil(page.total / data.pageSize),
    };
  });
