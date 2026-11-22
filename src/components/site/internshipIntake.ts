import type { IntakeBody } from "./InternshipForm";

export type InternshipIntake = { version: string; settings: IntakeBody };

const intakeDateFormat = new Intl.DateTimeFormat("zh-HK", {
  timeZone: "Asia/Hong_Kong",
  dateStyle: "long",
  timeStyle: "short",
});

function isIntakeDate(value: unknown): value is string | null | undefined {
  return (
    value == null ||
    (typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
      Number.isFinite(Date.parse(value)))
  );
}

export function internshipIntakeWindow(settings: IntakeBody, now: number) {
  const opens = settings.opens_at ? Date.parse(settings.opens_at) : -Infinity;
  const closes = settings.closes_at ? Date.parse(settings.closes_at) : Infinity;
  if (!settings.enabled || now >= closes) return { status: "closed", nextChange: null } as const;
  if (now < opens) {
    return {
      status: "scheduled",
      opening: intakeDateFormat.format(opens),
      nextChange: opens,
    } as const;
  }
  return { status: "open", nextChange: closes } as const;
}

/**
 * The intake arrives over the network. Anything that is not the expected shape
 * (an error body from a failed request, an empty RPC result) is rejected here,
 * so the form shows its own load error instead of throwing during render and
 * taking the whole page down to the root error screen.
 */
export function parseInternshipIntake(data: unknown): InternshipIntake | null {
  if (!data || typeof data !== "object") return null;
  const { version, settings } = data as { version?: unknown; settings?: unknown };
  if (typeof version !== "string" || !settings || typeof settings !== "object") return null;
  const body = settings as Partial<Record<keyof IntakeBody, unknown>>;
  if (typeof body.enabled !== "boolean" || typeof body.name !== "string") return null;
  if (!Array.isArray(body.shelters) || !body.shelters.every((s) => s === "cat" || s === "dog"))
    return null;
  if (body.enabled && body.shelters.length === 0) return null;
  if (!isIntakeDate(body.opens_at) || !isIntakeDate(body.closes_at)) return null;
  if (body.opens_at && body.closes_at && Date.parse(body.opens_at) >= Date.parse(body.closes_at))
    return null;
  return {
    version,
    settings: {
      enabled: body.enabled,
      name: body.name,
      shelters: body.shelters,
      opens_at: typeof body.opens_at === "string" ? body.opens_at : null,
      closes_at: typeof body.closes_at === "string" ? body.closes_at : null,
      instructions: typeof body.instructions === "string" ? body.instructions : "",
    },
  };
}
