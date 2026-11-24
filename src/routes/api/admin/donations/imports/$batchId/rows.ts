import { createFileRoute } from "@tanstack/react-router";

import { createImportRowsHandler, createLiveImportDependencies } from "../-handlers";

export const Route = createFileRoute("/api/admin/donations/imports/$batchId/rows")({
  server: {
    handlers: {
      GET: ({ request, params }) =>
        createImportRowsHandler(createLiveImportDependencies())(request, params.batchId),
    },
  },
});
