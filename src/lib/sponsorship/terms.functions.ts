import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import type { SponsorshipTerms } from "./terms.server";

export type SponsorshipLanguage = "zh-HK" | "en";

export type SponsorshipTermsAvailability =
  | { status: "loaded"; terms: Record<SponsorshipLanguage, SponsorshipTerms | null> }
  | { status: "error" };

export const getPublicSponsorshipTerms = createServerFn({ method: "GET" }).handler(
  async (): Promise<SponsorshipTermsAvailability> => {
    setResponseHeader("cache-control", "no-store");
    const { loadPublishedSponsorshipTerms } = await import("./terms.server");
    try {
      return { status: "loaded", terms: await loadPublishedSponsorshipTerms() };
    } catch {
      return { status: "error" };
    }
  },
);
