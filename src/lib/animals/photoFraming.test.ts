import { expect, test } from "bun:test";
import { photoFramingSchema, photoFramingStyle, photoProposalFileSchema } from "./photoFraming";

const crop = {
  mode: "crop" as const,
  sourceWidth: 900,
  sourceHeight: 1200,
  left: 150,
  top: 300,
  side: 600,
};

test("positions the reviewed square inside an unmodified source image", () => {
  expect(photoFramingSchema.parse(crop)).toEqual(crop);
  expect(photoFramingStyle(crop)).toEqual({
    position: "absolute",
    objectFit: "fill",
    width: "150%",
    height: "200%",
    left: "-25%",
    top: "-50%",
  });
  expect(photoFramingStyle({ mode: "fit" }).objectFit).toBe("contain");
});

test("rejects duplicate sources, out-of-bounds crops, and zoom beyond 3×", () => {
  expect(photoFramingSchema.safeParse({ ...crop, left: 301 }).success).toBe(false);
  expect(photoFramingSchema.safeParse({ ...crop, side: 299 }).success).toBe(false);
  const proposal = { source: "https://fixture.invalid/cat.jpg", framing: crop, review: true };
  expect(photoProposalFileSchema.safeParse({ proposals: [proposal, proposal] }).success).toBe(
    false,
  );
});
