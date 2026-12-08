import { describe, expect, test } from "bun:test";

import { animalFocalAfterDrag, clampAnimalFocal } from "./animalPhotoCrop";

describe("animal photo crop position", () => {
  test("clamps and rounds values into the 0-100 range", () => {
    expect(clampAnimalFocal(-4)).toBe(0);
    expect(clampAnimalFocal(104)).toBe(100);
    expect(clampAnimalFocal(49.6)).toBe(50);
    expect(clampAnimalFocal(Number.NaN)).toBe(50);
  });

  test("dragging the photo right and down shows more of its left and top", () => {
    expect(
      animalFocalAfterDrag({ x: 50, y: 50 }, { dx: 100, dy: 50, width: 400, height: 200 }),
    ).toEqual({ x: 25, y: 25 });
    expect(
      animalFocalAfterDrag({ x: 50, y: 50 }, { dx: -100, dy: -50, width: 400, height: 200 }),
    ).toEqual({ x: 75, y: 75 });
  });

  test("does not divide by a zero-sized frame", () => {
    expect(
      animalFocalAfterDrag({ x: 50, y: 50 }, { dx: 100, dy: 100, width: 0, height: 0 }),
    ).toEqual({ x: 0, y: 0 });
  });
});
