/** A main-photo crop position, as percentages from the top-left of the source. */
export type AnimalFocalPoint = { x: number; y: number };

export function clampAnimalFocal(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.min(100, Math.max(0, Math.round(value)));
}

/**
 * Dragging the image right reveals more of its left side, so the focal percentage
 * decreases. The caller supplies the frame size so the movement is proportional.
 */
export function animalFocalAfterDrag(
  start: AnimalFocalPoint,
  drag: { dx: number; dy: number; width: number; height: number },
): AnimalFocalPoint {
  const width = Math.max(1, drag.width);
  const height = Math.max(1, drag.height);
  return {
    x: clampAnimalFocal(start.x - (drag.dx / width) * 100),
    y: clampAnimalFocal(start.y - (drag.dy / height) * 100),
  };
}
