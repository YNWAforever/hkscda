/**
 * One style for the animal editor's native file pickers (main photo and gallery), so the two
 * read as the same kind of control. The input stays a real, visible `<input type="file">` (the
 * E2E suite and assistive tech address it directly); Tailwind's `file:` variant styles its button.
 */
export const animalPhotoInputClass = [
  "block w-full text-sm text-[var(--color-text-muted)]",
  "file:mr-3 file:cursor-pointer file:rounded-md file:border file:border-solid",
  "file:border-[var(--color-primary)] file:bg-[var(--color-primary-highlight)]",
  "file:px-3 file:py-2 file:text-sm file:font-medium file:text-[var(--color-primary)]",
  "hover:file:bg-[var(--color-surface-offset)]",
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
  "disabled:cursor-not-allowed disabled:opacity-60",
].join(" ");
