import { createFileRoute } from "@tanstack/react-router";

import { createHandlers } from "../-handlers";

export const Route = createFileRoute("/api/admin/content/$id/updates")({
  server: {
    handlers: {
      POST: ({ request, params }) => createHandlers().createStoryUpdate({ request, params }),
      // Correct one existing update in place (UX round 2, #8); sparse delta in the body.
      PATCH: ({ request, params }) => createHandlers().editStoryUpdate({ request, params }),
    },
  },
});
