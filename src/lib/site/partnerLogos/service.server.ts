import type { SupabaseClient } from "@supabase/supabase-js";

import { partnerLogoCommandSchema } from "./schemas";
import { listPartnerLogos, mutatePartnerLogo, partnerLogoPublicUrl } from "./repository.server";
import type { PartnerLogo, PartnerLogoCommand, PublicPartnerLogo } from "./types";

/**
 * Validates a command before it reaches the audited database function, so a malformed
 * payload is a 400 in the API layer rather than a database exception.
 */
export function createPartnerLogoService({ client }: { client: SupabaseClient }) {
  return {
    list(): Promise<PartnerLogo[]> {
      return listPartnerLogos(client);
    },

    async command(actorUserId: string, input: unknown): Promise<unknown> {
      const parsed = partnerLogoCommandSchema.parse(input) as PartnerLogoCommand;
      return mutatePartnerLogo(client, actorUserId, parsed);
    },
  };
}

/** Active logos in display order, with the public URL the home page renders. */
export async function readPublicPartnerLogos(client: SupabaseClient): Promise<PublicPartnerLogo[]> {
  const logos = await listPartnerLogos(client);
  return logos
    .filter((logo) => logo.isActive)
    .map((logo) => ({
      id: logo.id,
      name: logo.name,
      url: partnerLogoPublicUrl(client, logo.imagePath),
      width: logo.width,
      height: logo.height,
    }));
}
