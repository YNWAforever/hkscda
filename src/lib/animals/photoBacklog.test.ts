import { expect, test } from "bun:test";

import { draftBodyWithPhoto } from "./photoBacklog";

test("a backlog photo stays private and preserves the existing draft", () => {
  const body = draftBodyWithPhoto(
    {
      name: "Mimi",
      type: "cat",
      gender: "female",
      status: "available",
      publication_state: "published",
      image_url: null,
      gallery: [{ id: "gallery-1" }],
    },
    null,
    "animal/version/photo.jpg",
  );
  expect(body.draft_image_path).toBe("animal/version/photo.jpg");
  expect(body.publication_state).toBe("published");
  expect(body.image_url).toBeNull();
  expect(body.gallery).toEqual([{ id: "gallery-1" }]);
});
