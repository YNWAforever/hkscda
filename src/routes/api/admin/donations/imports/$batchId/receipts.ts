import { createFileRoute } from "@tanstack/react-router";

import { createImportReceiptsHandler, createLiveImportDependencies } from "../-handlers";

export const Route = createFileRoute("/api/admin/donations/imports/$batchId/receipts")({
  server: {
    handlers: {
      POST: ({ request, params }) =>
        createImportReceiptsHandler(createLiveImportDependencies())(request, params.batchId),
    },
  },
});
