import { createFileRoute } from "@tanstack/react-router";

import { createHandlers } from "../-handlers";

export const Route = createFileRoute("/api/admin/content/$id/media")({
  server: {
    handlers: {
      POST: ({ request, params }) => createHandlers().createContentMedia({ request, params }),
      // Correct one existing photo's alt text, caption or cover in place (UX round 2, #9).
      PATCH: ({ request, params }) => createHandlers().editContentMedia({ request, params }),
    },
  },
});
