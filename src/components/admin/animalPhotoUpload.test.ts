import { expect, test } from "bun:test";

import { uploadAnimalPhoto, uploadAnimalPhotoOnce } from "./animalPhotoUpload";

test("uploads to the bucket bound to the signed URL response", async () => {
  const buckets: string[] = [];
  const file = new File(["photo bytes"], "cici.jpg", { type: "image/jpeg" });
  const result = await uploadAnimalPhoto(
    { animalId: "11111111-2222-4333-8444-555555555555", file },
    {
      requestUploadUrl: async () => ({
        bucket: "animal-images",
        path: "draft/cici.jpg",
        signedUrl: "https://storage.test/upload",
        token: "tok",
      }),
      uploadToSignedUrl: async (bucket) => {
        buckets.push(bucket);
        return { error: null };
      },
    },
  );
  expect(result).toEqual({ ok: true, path: "draft/cici.jpg", publicUrl: "" });
  expect(buckets).toEqual(["animal-images"]);
});

test("returns upload failure when storage rejects the request", async () => {
  const file = new File(["photo bytes"], "cici.jpg", { type: "image/jpeg" });
  await expect(
    uploadAnimalPhoto(
      { animalId: "11111111-2222-4333-8444-555555555555", file },
      {
        requestUploadUrl: async () => ({
          bucket: "animal-draft-images",
          path: "draft/cici.jpg",
          signedUrl: "https://storage.test/upload",
          token: "tok",
        }),
        uploadToSignedUrl: async () => {
          throw new Error("network unavailable");
        },
      },
    ),
  ).resolves.toEqual({ ok: false });
});

test("a file uploaded by an earlier (rebased or overtaken) save reuses its stored path", async () => {
  const uploaded = new WeakMap<File, string>();
  const requested: string[] = [];
  let n = 0;
  const deps = {
    requestUploadUrl: async (_animalId: string, f: File) => {
      requested.push(f.name);
      n += 1;
      return {
        bucket: "animal-draft-images",
        path: `draft/${n}-${f.name}`,
        signedUrl: "https://storage.test/upload",
        token: "tok",
      };
    },
    uploadToSignedUrl: async () => ({ error: null }),
  };
  const animalId = "11111111-2222-4333-8444-555555555555";
  const cover = new File(["photo bytes"], "cici.jpg", { type: "image/jpeg" });
  const galleryPhoto = new File(["more bytes"], "cici-2.jpg", { type: "image/jpeg" });

  const first = await uploadAnimalPhotoOnce(uploaded, { animalId, file: cover }, deps);
  const firstGallery = await uploadAnimalPhotoOnce(
    uploaded,
    { animalId, file: galleryPhoto },
    deps,
  );
  // The save was rebased on a stale draft: the next save sees the same File objects again.
  const second = await uploadAnimalPhotoOnce(uploaded, { animalId, file: cover }, deps);
  const secondGallery = await uploadAnimalPhotoOnce(
    uploaded,
    { animalId, file: galleryPhoto },
    deps,
  );

  expect(second).toEqual(first);
  expect(secondGallery).toEqual(firstGallery);
  expect(requested).toEqual(["cici.jpg", "cici-2.jpg"]);

  // A newly chosen file (even with the same name) is a new upload.
  const replacement = new File(["new bytes"], "cici.jpg", { type: "image/jpeg" });
  const third = await uploadAnimalPhotoOnce(uploaded, { animalId, file: replacement }, deps);
  expect(third).toEqual({ ok: true, path: "draft/3-cici.jpg", publicUrl: "" });
});

test("a failed upload is not remembered, so the next save retries it", async () => {
  const uploaded = new WeakMap<File, string>();
  let attempts = 0;
  const file = new File(["photo bytes"], "cici.jpg", { type: "image/jpeg" });
  const deps = {
    requestUploadUrl: async () => ({
      bucket: "animal-draft-images",
      path: "draft/cici.jpg",
      signedUrl: "https://storage.test/upload",
      token: "tok",
    }),
    uploadToSignedUrl: async () => {
      attempts += 1;
      return { error: attempts === 1 ? new Error("offline") : null };
    },
  };
  const input = { animalId: "11111111-2222-4333-8444-555555555555", file };
  expect(await uploadAnimalPhotoOnce(uploaded, input, deps)).toEqual({ ok: false });
  expect(await uploadAnimalPhotoOnce(uploaded, input, deps)).toEqual({
    ok: true,
    path: "draft/cici.jpg",
    publicUrl: "",
  });
  expect(attempts).toBe(2);
});

test("the animal editor uploads through the per-session cache, never directly", async () => {
  const source = await Bun.file(new URL("./AnimalForm.tsx", import.meta.url)).text();
  expect(source).not.toMatch(/\buploadAnimalPhoto\(/);
  expect(source.match(/uploadAnimalPhotoOnce\(uploadedPhotos,/g)?.length).toBe(2);
});
