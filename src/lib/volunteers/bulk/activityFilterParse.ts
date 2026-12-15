import type { ActivityFilter } from "./service";

export const activityStatuses = ["", "draft", "published", "cancelled", "closed"] as const;
export const activityScenarios = ["", "confirmed_group", "no_confirmed_group", "none"] as const;
export const activityReadiness = ["", "ready", "missing"] as const;
export const activitySortOrders = ["asc", "desc"] as const;
export const activityFilterLabelLimit = 80;
export const hkDatePattern = /^\d{4}-\d{2}-\d{2}$/;

export function isHkCalendarDate(value: string) {
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export function parseActivityRouteFilter(input: {
  from?: string;
  until?: string;
  shelter: string;
  template: string;
  status: string;
  scenario: string;
  readiness: string;
  shortage: boolean;
  sort: string;
}): ActivityFilter | null {
  const { from, until, shelter, template } = input;
  const status = activityStatuses.find((value) => value === input.status);
  const scenario = activityScenarios.find((value) => value === input.scenario);
  const readiness = activityReadiness.find((value) => value === input.readiness);
  const sort = activitySortOrders.find((value) => value === input.sort);
  if (
    (from !== undefined && (!hkDatePattern.test(from) || !isHkCalendarDate(from))) ||
    (until !== undefined && (!hkDatePattern.test(until) || !isHkCalendarDate(until))) ||
    (from && until && from > until) ||
    shelter.length > activityFilterLabelLimit ||
    template.length > activityFilterLabelLimit ||
    status === undefined ||
    scenario === undefined ||
    readiness === undefined ||
    sort === undefined
  ) {
    return null;
  }
  return { ...input, status, scenario, readiness, sort };
}

export function hkDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addHkDays(date: string, days: number) {
  const parsed = new Date(`${date}T12:00:00+08:00`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return hkDate(parsed);
}
