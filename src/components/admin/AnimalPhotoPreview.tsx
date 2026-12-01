import { useEffect, useState } from "react";

export function AnimalPhotoPreview({
  file,
  url,
  alt,
  focalX = 50,
  focalY = 50,
}: {
  file?: File | null;
  url?: string | null;
  alt: string;
  focalX?: number;
  focalY?: number;
}) {
  const [local, setLocal] = useState<{ file: File; url: string } | null>(null);
  useEffect(() => {
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    setLocal({ file, url: objectUrl });
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  const src = file ? (local?.file === file ? local.url : null) : url;
  return src ? (
    <img
      src={src}
      alt={alt}
      style={{ objectPosition: `${focalX}% ${focalY}%` }}
      className="mt-2 h-32 w-40 max-w-full rounded-lg object-cover"
    />
  ) : null;
}
