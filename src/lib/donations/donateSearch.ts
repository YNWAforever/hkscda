import {
  donationContexts,
  donationPlacements,
  donationPurposes,
  donationTriggers,
  type DonationPurpose,
} from "./contracts";
import type { DonationAttribution } from "./attribution";

const donationStatuses = ["success", "cancelled", "paypal-approved", "pending"] as const;
const donationLanguages = ["zh-HK", "en"] as const;

export type DonateSearch = Partial<DonationAttribution> & {
  lang?: (typeof donationLanguages)[number];
  purpose?: DonationPurpose;
  status?: (typeof donationStatuses)[number];
  donation?: string;
};

function record(input: unknown): Record<string, unknown> {
  return input && typeof input === "object" && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};
}

export function parseDonateSearch(input: unknown): DonateSearch {
  const value = record(input);
  const parsed: DonateSearch = {};
  if (value.source === "contextual-cta") parsed.source = "contextual-cta";
  if (donationContexts.includes(value.context as never))
    parsed.context = value.context as DonationAttribution["context"];
  if (donationPurposes.includes(value.purpose as never))
    parsed.purpose = value.purpose as DonationPurpose;
  if (donationPlacements.includes(value.placement as never))
    parsed.placement = value.placement as DonationAttribution["placement"];
  if (donationTriggers.includes(value.trigger as never))
    parsed.trigger = value.trigger as DonationAttribution["trigger"];
  if (donationLanguages.includes(value.lang as never))
    parsed.lang = value.lang as DonateSearch["lang"];
  if (donationStatuses.includes(value.status as never))
    parsed.status = value.status as DonateSearch["status"];
  if (typeof value.donation === "string") parsed.donation = value.donation;
  return parsed;
}

/** Compatibility object for tests and callers that only need a parse method. */
export const donateSearchSchema = { parse: parseDonateSearch };

export function extractDonationAttribution(search: DonateSearch) {
  if (
    search.source === "contextual-cta" &&
    donationContexts.includes(search.context as never) &&
    donationPurposes.includes(search.purpose as never) &&
    donationPlacements.includes(search.placement as never) &&
    donationTriggers.includes(search.trigger as never)
  )
    return {
      source: "contextual-cta" as const,
      context: search.context as DonationAttribution["context"],
      purpose: search.purpose as DonationPurpose,
      placement: search.placement as DonationAttribution["placement"],
      trigger: search.trigger as DonationAttribution["trigger"],
    } satisfies DonationAttribution;
  return undefined;
}
