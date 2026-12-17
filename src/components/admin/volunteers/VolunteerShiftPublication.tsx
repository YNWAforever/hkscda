import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { fetchAdminJson } from "../../../lib/admin/http";
import { volunteerAdminErrorMessage } from "../../../lib/volunteers/adminErrors";
import { shiftPreviewSchema, type ShiftPreview } from "../../../lib/volunteers/policy/service";
import { Button } from "../../ui/button";
import { ConfirmActionDialog } from "../ConfirmActionDialog";
import { useAdminLanguage } from "../adminI18n";
import { pickAdminCopy } from "../i18n/copy";
import { formatAdminDateTime, formatAdminNumber } from "../i18n/format";
import { refreshVolunteerQueries } from "./refreshVolunteerQueries";
import { shiftPublicationCopy } from "./shiftPublicationCopy";
import { VolunteerLink } from "./VolunteerLink";

const publishedSchema = z.object({ kind: z.literal("generated"), activity_id: z.uuid() });

function submit(body: object) {
  return fetchAdminJson<unknown>("/api/admin/volunteers/settings", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function VolunteerShiftPublication({
  templateKey,
  initialDate = "",
  credentialLabels,
}: {
  templateKey: string;
  initialDate?: string;
  credentialLabels: Record<string, string>;
}) {
  const { language } = useAdminLanguage();
  const copy = pickAdminCopy(shiftPublicationCopy, language);
  const queryClient = useQueryClient();
  const [date, setDate] = useState(initialDate);
  const [reviewed, setReviewed] = useState<{ preview: ShiftPreview; key: string } | null>(null);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [published, setPublished] = useState<{ date: string; id: string } | null>(null);
  const preview = useMutation({
    mutationFn: async (selectedDate: string) => {
      const response = await submit({
        action: "preview_shift",
        template_key: templateKey,
        date: selectedDate,
      });
      const parsed = shiftPreviewSchema.safeParse(response);
      if (
        !parsed.success ||
        parsed.data.date !== selectedDate ||
        parsed.data.template_key !== templateKey
      ) {
        throw new Error(copy.invalidResponse);
      }
      return parsed.data;
    },
    onMutate: () => {
      setReviewed(null);
      setPublished(null);
    },
    onSuccess: (result) => setReviewed({ preview: result, key: crypto.randomUUID() }),
  });

  const active = reviewed?.preview.date === date ? reviewed : null;
  const fmtDate = (value: string) => formatAdminDateTime(value, language);
  const fmtNumber = (value: number) => formatAdminNumber(value, language);
  const errorText = (error: unknown) =>
    volunteerAdminErrorMessage(error, language) || copy.invalidResponse;
  async function publishReviewedShift() {
    if (!active) throw new Error(copy.invalidResponse);
    try {
      const result = publishedSchema.parse(
        await submit({
          action: "generate",
          template_key: active.preview.template_key,
          date: active.preview.date,
          expected_policy_version_id: active.preview.policy_version_id,
          idempotency_key: active.key,
        }),
      );
      setPublished({ date: active.preview.date, id: result.activity_id });
      setReviewed(null);
      void refreshVolunteerQueries(queryClient, "activity", language);
    } catch (error) {
      throw new Error(errorText(error));
    }
  }

  const when =
    active && `${fmtDate(active.preview.starts_at)} – ${fmtDate(active.preview.ends_at)}`;
  return (
    <section
      id="shift-publication"
      className="space-y-3 rounded-lg border border-[var(--color-border)] p-4"
    >
      <h2 className="font-bold">{copy.title}</h2>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">
          {copy.date}
          <input
            type="date"
            className="min-h-11 rounded-md border border-[var(--color-border)] px-2"
            value={date}
            disabled={preview.isPending || showConfirmation}
            onChange={(event) => {
              setDate(event.target.value);
              setReviewed(null);
              setPublished(null);
              preview.reset();
            }}
          />
        </label>
        <Button
          type="button"
          disabled={!date || preview.isPending || showConfirmation}
          onClick={() => preview.mutate(date)}
        >
          {copy.preview}
        </Button>
      </div>
      {preview.isPending ? <p role="status">{copy.previewing}</p> : null}
      {preview.error ? <p role="alert">{errorText(preview.error)}</p> : null}
      {active && when ? (
        <div className="space-y-2 rounded-md border border-[var(--color-border)] p-3">
          <h3 className="font-semibold">{active.preview.title}</h3>
          <p>{copy.previewOnly}</p>
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="font-medium">{copy.time}</dt>
              <dd>{when}</dd>
            </div>
            <div>
              <dt className="font-medium">{copy.location}</dt>
              <dd>{active.preview.location}</dd>
            </div>
            <div>
              <dt className="font-medium">{copy.capacity}</dt>
              <dd>{fmtNumber(active.preview.capacity)}</dd>
            </div>
            <div>
              <dt className="font-medium">{copy.eligibility}</dt>
              <dd>
                {[
                  copy.age(fmtNumber(active.preview.minimum_age)),
                  ...active.preview.eligible_tiers.map((tier) => copy.tiers[tier]),
                ].join(copy.separator)}
              </dd>
            </div>
            {active.preview.credentials.keys.length > 0 ? (
              <div>
                <dt className="font-medium">{copy.credentials[active.preview.credentials.mode]}</dt>
                <dd>
                  {active.preview.credentials.keys
                    .map((key) => credentialLabels[key] ?? key)
                    .join(copy.separator)}
                </dd>
              </div>
            ) : null}
            <div>
              <dt className="font-medium">{copy.booking}</dt>
              <dd>{active.preview.auto_approve ? copy.automatic : copy.manual}</dd>
            </div>
          </dl>
          <Button type="button" onClick={() => setShowConfirmation(true)}>
            {copy.publish}
          </Button>
        </div>
      ) : null}
      {published ? (
        <div className="space-y-1">
          <p role="status">{copy.published}</p>
          <VolunteerLink
            className="inline-flex min-h-11 items-center underline"
            href={`/admin/volunteers/calendar?date=${published.date}&activity_id=${published.id}`}
          >
            {copy.openSession}
          </VolunteerLink>
        </div>
      ) : null}
      <ConfirmActionDialog
        open={showConfirmation && Boolean(active)}
        onOpenChange={setShowConfirmation}
        title={copy.publish}
        consequence={active && when ? copy.consequence(active.preview.title, when) : ""}
        confirmLabel={copy.publish}
        reason="none"
        onConfirm={publishReviewedShift}
      />
    </section>
  );
}
