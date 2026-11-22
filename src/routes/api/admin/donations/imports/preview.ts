import { createFileRoute } from "@tanstack/react-router";

import { createImportPreviewHandler, createLiveImportDependencies } from "./-handlers";

export const Route = createFileRoute("/api/admin/donations/imports/preview")({
  server: {
    handlers: {
      POST: ({ request }) => createImportPreviewHandler(createLiveImportDependencies())(request),
    },
  },
});
