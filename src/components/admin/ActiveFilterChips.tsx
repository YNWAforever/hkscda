import { X } from "lucide-react";

import { cn } from "../../lib/utils";
import { filterChipsCopy } from "./filterChipsCopy";
import { useAdminCopy } from "./i18n/copy";

export type ActiveFilterChip = {
  key: string;
  label: string;
  value?: string;
  onRemove: () => void;
};

export function ActiveFilterChips({
  chips,
  onClearAll,
  className,
}: {
  chips: readonly ActiveFilterChip[];
  onClearAll?: () => void;
  className?: string;
}) {
  const copy = useAdminCopy(filterChipsCopy);
  if (chips.length === 0) return null;
  return (
    <div
      role="group"
      aria-label={copy.groupLabel}
      className={cn("flex flex-wrap items-center gap-2", className)}
    >
      <ul className="flex flex-wrap gap-2">
        {chips.map((chip) => {
          const text = chip.value ? copy.fieldValue(chip.label, chip.value) : chip.label;
          return (
            <li key={chip.key}>
              <button
                type="button"
                onClick={chip.onRemove}
                aria-label={copy.remove(text)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--color-primary)] bg-[var(--color-primary-highlight)] px-3 text-sm font-medium text-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              >
                <span>{text}</span>
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
      {onClearAll && (
        <button
          type="button"
          onClick={onClearAll}
          className="min-h-11 rounded-lg px-2 text-sm font-semibold text-[var(--color-primary)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
        >
          {copy.clearAll}
        </button>
      )}
    </div>
  );
}
