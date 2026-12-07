import { useEffect, useState } from "react";
import { useAdminCopy } from "./i18n/copy";
import { animalFormCopy } from "./animalFormCopy";

async function makeThumbnail(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 480 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  } finally {
    bitmap.close();
  }
}

export function AnimalPhotoPreview({
  file,
  url,
  alt,
  focalX = 50,
  focalY = 50,
  fit = "cover",
  className = "mt-2 h-32 w-40 max-w-full",
}: {
  file?: File | null;
  url?: string | null;
  alt: string;
  focalX?: number;
  focalY?: number;
  /** The main photo shows its whole frame; gallery previews keep the focal crop. */
  fit?: "cover" | "contain";
  className?: string;
}) {
  const copy = useAdminCopy(animalFormCopy).upload;
  const [local, setLocal] = useState<{ file: File; url: string | null } | null>(null);
  useEffect(() => {
    if (!file) return;
    let active = true;
    void makeThumbnail(file)
      .catch(() => null)
      .then((url) => {
        if (active) setLocal({ file, url });
      });
    return () => {
      active = false;
    };
  }, [file]);
  if (file && local?.file === file && !local.url)
    return <p className="text-xs">{copy.previewUnavailable}</p>;
  const src = file ? (local?.file === file ? local.url : null) : url;
  return src ? (
    <img
      src={src}
      alt={alt}
      style={{ objectPosition: `${focalX}% ${focalY}%` }}
      className={`rounded-lg ${fit === "contain" ? "object-contain" : "object-cover"} ${className}`}
    />
  ) : null;
}
