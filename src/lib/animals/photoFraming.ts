import { z } from "zod";

const pixels = z.number().int().min(1).max(20000);
const offset = z.number().int().min(0).max(20000);

export const photoFramingSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("fit") }).strict(),
  z
    .object({
      mode: z.literal("crop"),
      sourceWidth: pixels,
      sourceHeight: pixels,
      left: offset,
      top: offset,
      side: pixels,
    })
    .strict()
    .refine(
      (crop) =>
        crop.left + crop.side <= crop.sourceWidth &&
        crop.top + crop.side <= crop.sourceHeight &&
        crop.side * 3 >= Math.min(crop.sourceWidth, crop.sourceHeight),
    ),
]);

export type PhotoFraming = z.infer<typeof photoFramingSchema>;

export function photoFramingStyle(framing: PhotoFraming) {
  if (framing.mode === "fit") return { objectFit: "contain" as const, objectPosition: "center" };
  const percent = (value: number) => `${(value * 100) / framing.side}%`;
  return {
    position: "absolute" as const,
    objectFit: "fill" as const,
    width: percent(framing.sourceWidth),
    height: percent(framing.sourceHeight),
    left: percent(-framing.left),
    top: percent(-framing.top),
  };
}
