import { createContext } from "react";

import type { SponsorshipTermsAvailability } from "../../../lib/sponsorship/terms.functions";

export const SponsorshipSelectionContext = createContext<{
  state: "available" | "unavailable" | "error";
  retry: () => void;
} | null>(null);

export function sponsorshipSelectionState(availability: SponsorshipTermsAvailability) {
  if (availability.status === "error") return "error";
  return availability.terms["zh-HK"] || availability.terms.en ? "available" : "unavailable";
}
