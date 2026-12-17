import { useRef, useState } from "react";
import type { ContentDetail } from "../../../lib/content/types";
import { Button } from "../../ui/button";
import { useAdminCopy } from "../i18n/copy";
import { formatIsoForDatetimeLocal } from "./contentAdminLogic";
import { editorCopy } from "./editorCopy";
import { timingReviewCopy } from "./timingReviewCopy";

export type ContentScheduleDates = { effectiveFrom: string; effectiveUntil: string };

export function ContentScheduleForm({
  content,
  onSave,
  onCancel,
}: {
  content: ContentDetail;
  onSave: (dates: ContentScheduleDates) => Promise<void>;
  onCancel: () => void;
}) {
  const copy = useAdminCopy(timingReviewCopy);
  const settings = useAdminCopy(editorCopy).metadata;
  const [initial] = useState<ContentScheduleDates>(() => ({
    effectiveFrom: formatIsoForDatetimeLocal(content.effectiveFrom ?? ""),
    effectiveUntil: formatIsoForDatetimeLocal(content.effectiveUntil ?? ""),
  }));
  const [dates, setDates] = useState(initial);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const endInput = useRef<HTMLInputElement>(null);
  const saving = useRef(false);
  const invalidEnd =
    dates.effectiveFrom && dates.effectiveUntil && dates.effectiveFrom > dates.effectiveUntil;
  const changed =
    dates.effectiveFrom !== initial.effectiveFrom ||
    dates.effectiveUntil !== initial.effectiveUntil;
  return (
    <form
      className="space-y-3 rounded-lg border border-[var(--color-border)] p-4"
      onSubmit={async (event) => {
        event.preventDefault();
        if (invalidEnd) {
          endInput.current?.focus();
          return;
        }
        if (!changed || saving.current) return;
        saving.current = true;
        setPending(true);
        setFailed(false);
        try {
          await onSave(dates);
        } catch {
          setFailed(true);
        } finally {
          saving.current = false;
          setPending(false);
        }
      }}
    >
      <h3 className="font-semibold">{copy.scheduleHeading}</h3>
      {content.status === "published" && <p className="text-sm">{copy.scheduleNote}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="min-w-0 text-sm">
          {settings.effectiveFrom}
          <input
            id="content-review-schedule-start"
            type="datetime-local"
            value={dates.effectiveFrom}
            disabled={pending}
            onChange={(event) => setDates({ ...dates, effectiveFrom: event.target.value })}
            className="block min-h-11 w-full rounded border px-2"
          />
        </label>
        <label className="min-w-0 text-sm">
          {settings.effectiveUntil}
          <input
            ref={endInput}
            type="datetime-local"
            value={dates.effectiveUntil}
            disabled={pending}
            aria-invalid={Boolean(invalidEnd)}
            aria-describedby={invalidEnd ? "content-review-schedule-error" : undefined}
            onChange={(event) => setDates({ ...dates, effectiveUntil: event.target.value })}
            className="block min-h-11 w-full rounded border px-2"
          />
          {invalidEnd && (
            <p
              id="content-review-schedule-error"
              role="alert"
              className="text-[var(--color-error)]"
            >
              {copy.invalidEnd}
            </p>
          )}
        </label>
      </div>
      {failed && <p role="alert">{copy.scheduleFailed}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!changed || pending}>
          {copy.saveSchedule}
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
          {copy.cancelSchedule}
        </Button>
      </div>
    </form>
  );
}
