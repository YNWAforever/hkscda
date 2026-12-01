import { createServerFn } from "@tanstack/react-start";

import type { PublicPartnerLogo } from "./types";

/** Only managed, visible records appear on the homepage. */
export const getPublicPartnerLogos = createServerFn({ method: "GET" }).handler(
  async (): Promise<PublicPartnerLogo[]> => {
    const [{ createSupabaseServiceClient }, { readPublicPartnerLogos }] = await Promise.all([
      import("../../supabase.server"),
      import("./service.server"),
    ]);
    return readPublicPartnerLogos(createSupabaseServiceClient());
  },
);
