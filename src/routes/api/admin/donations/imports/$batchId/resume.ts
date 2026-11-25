import { createFileRoute } from "@tanstack/react-router";

import { createImportResumeHandler, createLiveImportDependencies } from "../-handlers";

export const Route = createFileRoute("/api/admin/donations/imports/$batchId/resume")({
  server: {
    handlers: {
      POST: ({ request, params }) =>
        createImportResumeHandler(createLiveImportDependencies())(request, params.batchId),
    },
  },
});
