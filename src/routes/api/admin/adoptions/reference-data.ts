import { createFileRoute } from "@tanstack/react-router";

import { createHandlers } from "./-handlers";

export const Route = createFileRoute("/api/admin/adoptions/reference-data")({
  server: {
    handlers: {
      GET: ({ request }) => createHandlers().getCoordinatorReferenceData({ request }),
    },
  },
});
