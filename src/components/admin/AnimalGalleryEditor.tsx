import { useState } from "react";
import { ImagePlus } from "lucide-react";
import { AnimalPhotoPreview } from "./AnimalPhotoPreview";
import {
  ANIMAL_GALLERY_LIMIT,
  ANIMAL_IMAGE_MIME_TYPES,
  animalPhotoFileIssue,
} from "../../lib/animals/photoUpload";
import { Button } from "@/components/ui/button";
import type { AnimalGalleryItem } from "../../types/animal";
import { animalFormCopy } from "./animalFormCopy";
import { animalPhotoInputClass } from "./animalPhotoInput";
import { useAdminCopy } from "./i18n/copy";

export type EditableGalleryItem = AnimalGalleryItem & { file?: File; previewFile?: File };

export function AnimalGalleryEditor({
  items,
  photoUrls = {},
  onChange,
}: {
  items: EditableGalleryItem[];
  photoUrls?: Record<string, string>;
  onChange: (items: EditableGalleryItem[]) => void;
}) {
  const { gallery: copy, upload } = useAdminCopy(animalFormCopy);
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const update = (index: number, patch: Partial<EditableGalleryItem>) =>
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const move = (index: number, offset: number) => {
    const next = [...items],
      target = index + offset;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next.map((item, sort_order) => ({ ...item, sort_order })));
  };
  return (
    <fieldset className="space-y-3 rounded-lg border border-[var(--color-border)] p-4">
      <legend className="px-1 text-sm font-semibold">{copy.legend}</legend>
      <div className="rounded-lg border border-dashed border-[var(--color-border)] bg-[var(--color-surface-offset)] p-3">
        <label
          htmlFor="animal-gallery-photos"
          className="flex items-center gap-2 text-sm font-medium text-[var(--color-panel)]"
        >
          <ImagePlus className="h-4 w-4 text-[var(--color-primary)]" aria-hidden />
          {copy.addLabel}
        </label>
        <p id="animal-gallery-photos-hint" className="mt-1 text-xs text-[var(--color-text-muted)]">
          {copy.pickerHint} {upload.formats}
        </p>
        <input
          id="animal-gallery-photos"
          aria-label={copy.addLabel}
          aria-describedby="animal-gallery-photos-hint animal-gallery-hint"
          type="file"
          accept={ANIMAL_IMAGE_MIME_TYPES.join(",")}
          multiple
          className={`mt-2 ${animalPhotoInputClass}`}
          onChange={(event) => {
            const errors: string[] = [];
            const valid = Array.from(event.target.files ?? []).filter((file) => {
              const issue = animalPhotoFileIssue(file);
              if (issue) errors.push(`${file.name} · ${upload[issue]}`);
              return !issue;
            });
            const available = Math.max(0, ANIMAL_GALLERY_LIMIT - items.length);
            if (valid.length > available) errors.push(upload.limit);
            setFileErrors(errors);
            const added = valid.slice(0, available).map((file, offset) => ({
              id: crypto.randomUUID(),
              url: null,
              draft_path: null,
              alt_zh: "",
              alt_en: "",
              source: "",
              focal_x: 50,
              focal_y: 50,
              review_status: "pending" as const,
              sort_order: items.length + offset,
              file,
            }));
            if (added.length) onChange([...items, ...added]);
            event.currentTarget.value = "";
          }}
        />
        <p id="animal-gallery-hint" className="mt-2 text-xs text-[var(--color-text-muted)]">
          {copy.hint}
        </p>
      </div>
      {fileErrors.length > 0 && (
        <p role="alert" className="text-sm text-[var(--color-error)]">
          {fileErrors.join(" ")}
        </p>
      )}
      {items.map((item, index) => (
        <article key={item.id} className="space-y-2 rounded border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <strong>{copy.photoNumber(index + 1)}</strong>
            <Button
              variant="outline"
              type="button"
              onClick={() => move(index, -1)}
              disabled={index === 0}
            >
              {copy.moveUp}
            </Button>
            <Button
              variant="outline"
              type="button"
              onClick={() => move(index, 1)}
              disabled={index === items.length - 1}
            >
              {copy.moveDown}
            </Button>
            <Button
              variant="outline"
              type="button"
              onClick={() =>
                onChange(
                  items
                    .filter((_, i) => i !== index)
                    .map((x, sort_order) => ({ ...x, sort_order })),
                )
              }
            >
              {copy.remove}
            </Button>
          </div>
          <AnimalPhotoPreview
            file={item.file ?? item.previewFile}
            url={item.draft_path ? photoUrls[item.draft_path] : item.url}
            alt={item.alt_zh || item.file?.name || copy.photoNumber(index + 1)}
            focalX={item.focal_x}
            focalY={item.focal_y}
          />
          {item.file && <p className="break-all text-xs">{item.file.name}</p>}
          <label className="block text-sm">
            {copy.altZh} · {upload.required}
            <input
              id={`gallery-${item.id}-altZh`}
              required
              className="mt-1 w-full rounded border px-2 py-1"
              value={item.alt_zh}
              onChange={(e) => update(index, { alt_zh: e.target.value })}
            />
          </label>
          <label className="block text-sm">
            {copy.altEn}
            <input
              className="mt-1 w-full rounded border px-2 py-1"
              value={item.alt_en ?? ""}
              onChange={(e) => update(index, { alt_en: e.target.value })}
            />
          </label>
          <label className="block text-sm">
            {copy.source} · {upload.required}
            <input
              id={`gallery-${item.id}-source`}
              required
              className="mt-1 w-full rounded border px-2 py-1"
              value={item.source}
              onChange={(e) => update(index, { source: e.target.value })}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">
              {copy.focalX(item.focal_x)}
              <input
                className="w-full"
                type="range"
                min="0"
                max="100"
                value={item.focal_x}
                onChange={(e) => update(index, { focal_x: Number(e.target.value) })}
              />
            </label>
            <label className="text-sm">
              {copy.focalY(item.focal_y)}
              <input
                className="w-full"
                type="range"
                min="0"
                max="100"
                value={item.focal_y}
                onChange={(e) => update(index, { focal_y: Number(e.target.value) })}
              />
            </label>
          </div>
          <label className="block text-sm">
            {copy.reviewStatus}
            <select
              className="ml-2 rounded border px-2 py-1"
              value={item.review_status}
              onChange={(e) =>
                update(index, {
                  review_status: e.target.value as AnimalGalleryItem["review_status"],
                })
              }
            >
              <option value="pending">{copy.pending}</option>
              <option value="approved">{copy.approved}</option>
              <option value="rejected">{copy.rejected}</option>
            </select>
          </label>
        </article>
      ))}
    </fieldset>
  );
}
