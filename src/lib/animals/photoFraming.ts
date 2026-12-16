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

const source = z.url({ protocol: /^https$/ }).max(2048);
const proposal = z
  .object({
    source,
    framing: photoFramingSchema,
    review: z.boolean(),
  })
  .strict();
const approval = z
  .object({
    animalId: z.uuid(),
    source,
    framing: photoFramingSchema,
    expectedBatchId: z.uuid().nullable(),
  })
  .strict();

export const photoProposalFileSchema = z
  .object({
    proposals: z
      .array(proposal)
      .min(1)
      .max(48)
      .refine((rows) => new Set(rows.map((row) => row.source)).size === rows.length),
  })
  .strict();

export const photoFramingCommandSchema = z.discriminatedUnion("action", [
  photoProposalFileSchema.extend({ action: z.literal("preview") }),
  z
    .object({
      action: z.literal("approve"),
      batchId: z.uuid(),
      items: z
        .array(approval)
        .min(1)
        .max(48)
        .refine((rows) => new Set(rows.map((row) => row.animalId)).size === rows.length),
    })
    .strict(),
  z.object({ action: z.literal("undo"), batchId: z.uuid() }).strict(),
]);

export type PhotoFramingCommand = z.infer<typeof photoFramingCommandSchema>;

export type PhotoFramingPreview = z.infer<typeof proposal> & {
  animal: {
    id: string;
    name: string;
    type: "cat" | "dog";
    focalX: number;
    focalY: number;
    framing: PhotoFraming | null;
    batchId: string | null;
  } | null;
};

export type PhotoFramingBatch = {
  id: string;
  createdAt: string;
  undoneAt: string | null;
  count: number;
};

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
