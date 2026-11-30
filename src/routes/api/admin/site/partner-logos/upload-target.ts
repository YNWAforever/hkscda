import { createFileRoute } from "@tanstack/react-router";

import { createPartnerLogoHandlers } from "../partner-logos";

export const Route = createFileRoute("/api/admin/site/partner-logos/upload-target")({
  server: {
    handlers: {
      POST: ({ request }) => createPartnerLogoHandlers().uploadTarget({ request }),
    },
  },
});
