import { describe, expect, test } from "bun:test";

import {
  ANIMAL_LISTING_DENSITY_KEY,
  parseAnimalListingDensity,
  readAnimalListingDensity,
  writeAnimalListingDensity,
} from "./animalListingDensity";

function storage(initial: string | null = null) {
  let value = initial;
  return {
    getItem: (key: string) => (key === ANIMAL_LISTING_DENSITY_KEY ? value : null),
    setItem: (key: string, next: string) => {
      if (key === ANIMAL_LISTING_DENSITY_KEY) value = next;
    },
    read: () => value,
  };
}

describe("animal listing density", () => {
  test("only the stored compact value selects two-up cards", () => {
    expect(parseAnimalListingDensity("compact")).toBe("compact");
    expect(parseAnimalListingDensity("standard")).toBe("standard");
    expect(parseAnimalListingDensity(null)).toBe("standard");
    expect(parseAnimalListingDensity("something else")).toBe("standard");
  });

  test("reads the stored choice and survives a storage failure", () => {
    expect(readAnimalListingDensity(storage("compact"))).toBe("compact");
    expect(readAnimalListingDensity(storage())).toBe("standard");
    expect(
      readAnimalListingDensity({
        getItem() {
          throw new Error("storage unavailable");
        },
      }),
    ).toBe("standard");
  });

  test("writes the choice and ignores a refusing browser", () => {
    const fake = storage();
    writeAnimalListingDensity("compact", fake);
    expect(fake.read()).toBe("compact");
    expect(() =>
      writeAnimalListingDensity("compact", {
        setItem() {
          throw new Error("quota exceeded");
        },
      }),
    ).not.toThrow();
  });
});
