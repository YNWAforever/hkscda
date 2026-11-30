import { createServerFn } from "@tanstack/react-start";

import type { PublicPartnerLogo } from "./types";

/**
 * Active partner logos for the public home page. A failure returns an empty list so the
 * section falls back to its built-in logos instead of blanking the page.
 */
export const getPublicPartnerLogos = createServerFn({ method: "GET" }).handler(
  async (): Promise<PublicPartnerLogo[]> => {
    const [{ createSupabaseServiceClient }, { readPublicPartnerLogos }] = await Promise.all([
      import("../../supabase.server"),
      import("./service.server"),
    ]);
    try {
      return await readPublicPartnerLogos(createSupabaseServiceClient());
    } catch {
      return [];
    }
  },
);
