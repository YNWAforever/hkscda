/**
 * The public listing lets a phone show one large card or two compact cards per
 * row. Compact is the default so a phone shows more animals immediately; the
 * choice is a client preference in localStorage, and the effect below adopts a
 * stored standard choice after hydration.
 */
export type AnimalListingDensity = "standard" | "compact";

export const ANIMAL_LISTING_DENSITY_KEY = "hkscda.animal-listing-density";

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem">;

export function parseAnimalListingDensity(value: string | null): AnimalListingDensity {
  return value === "standard" ? "standard" : "compact";
}

function browserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readAnimalListingDensity(
  storage: ReadStorage | null = browserStorage(),
): AnimalListingDensity {
  try {
    return parseAnimalListingDensity(storage?.getItem(ANIMAL_LISTING_DENSITY_KEY) ?? null);
  } catch {
    return "compact";
  }
}

export function writeAnimalListingDensity(
  density: AnimalListingDensity,
  storage: WriteStorage | null = browserStorage(),
): void {
  try {
    storage?.setItem(ANIMAL_LISTING_DENSITY_KEY, density);
  } catch {
    // A private-mode browser can refuse storage; the session still keeps the state.
  }
}
