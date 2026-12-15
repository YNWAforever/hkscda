import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Move } from "lucide-react";
import { animalFocalAfterDrag, type AnimalFocalPoint } from "./animalPhotoCrop";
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
  editable = false,
  onFocalChange,
}: {
  file?: File | null;
  url?: string | null;
  alt: string;
  focalX?: number;
  focalY?: number;
  fit?: "cover" | "contain";
  className?: string;
  /** The main photo's square frame can be dragged to choose the visible crop. */
  editable?: boolean;
  onFocalChange?: (focal: AnimalFocalPoint) => void;
}) {
  const copy = useAdminCopy(animalFormCopy).upload;
  const [local, setLocal] = useState<{ file: File; url: string | null } | null>(null);
  const drag = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    focal: AnimalFocalPoint;
    width: number;
    height: number;
  } | null>(null);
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
  if (!src) return null;
  if (!editable) {
    return (
      <img
        src={src}
        alt={alt}
        style={{ objectPosition: `${focalX}% ${focalY}%` }}
        className={`rounded-lg ${fit === "contain" ? "object-contain" : "object-cover"} ${className}`}
      />
    );
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!onFocalChange) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      focal: { x: focalX, y: focalY },
      width: rect.width,
      height: rect.height,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId || !onFocalChange) return;
    onFocalChange(
      animalFocalAfterDrag(current.focal, {
        dx: event.clientX - current.startX,
        dy: event.clientY - current.startY,
        width: current.width,
        height: current.height,
      }),
    );
  };
  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <div
      role="img"
      aria-label={alt}
      data-photo-crop="main"
      className={`relative overflow-hidden rounded-lg bg-[var(--color-surface-offset)] ${className}`}
      style={{ aspectRatio: "1 / 1", cursor: "grab", touchAction: "none" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <img
        src={src}
        alt=""
        draggable={false}
        style={{ objectPosition: `${focalX}% ${focalY}%` }}
        className="h-full w-full select-none object-cover"
      />
      <span className="pointer-events-none absolute inset-x-2 bottom-2 flex items-center justify-center gap-1 rounded bg-[var(--color-panel)]/90 px-2 py-1 text-[11px] font-medium text-[var(--color-text-inverse)]">
        <Move className="h-3.5 w-3.5" aria-hidden />
        {copy.cropDrag}
      </span>
    </div>
  );
}
