import { createFileRoute } from "@tanstack/react-router";

import {
  createImportApplyHandler,
  createImportBatchesHandler,
  createLiveImportDependencies,
} from "./-handlers";

export const Route = createFileRoute("/api/admin/donations/imports/")({
  server: {
    handlers: {
      GET: ({ request }) => createImportBatchesHandler(createLiveImportDependencies())(request),
      POST: ({ request }) => createImportApplyHandler(createLiveImportDependencies())(request),
    },
  },
});
