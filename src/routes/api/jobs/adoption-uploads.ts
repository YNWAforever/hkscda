import { createFileRoute } from "@tanstack/react-router";

import { createSupabaseServiceClient } from "../../../lib/donations/supabase.server";
import {
  cleanupExpiredAdoptionUploads,
  createSupabaseAdoptionUploadCleanupPort,
} from "../../../lib/publicAdoption/uploadIntent.server";
import { authorizedCron } from "../../../lib/volunteers/jobs/auth.server";

type Dependencies = {
  secret: () => string | undefined;
  createClient: typeof createSupabaseServiceClient;
  createPort: typeof createSupabaseAdoptionUploadCleanupPort;
  cleanup: typeof cleanupExpiredAdoptionUploads;
  logger: Pick<Console, "error">;
};

export function createAdoptionUploadCleanupHandler(overrides: Partial<Dependencies> = {}) {
  const {
    secret = () => process.env.CRON_SECRET,
    createClient = createSupabaseServiceClient,
    createPort = createSupabaseAdoptionUploadCleanupPort,
    cleanup = cleanupExpiredAdoptionUploads,
    logger = console,
  } = overrides;

  return async (request: Request): Promise<Response> => {
    if (!authorizedCron(request, secret())) {
      return Response.json(
        { error: "unauthorized" },
        { status: 401, headers: { "cache-control": "no-store" } },
      );
    }
    // Report per-item failures and a failed listing as 500 (as /api/jobs/public-uploads
    // does), so the cron run is not shown as a success while uploads were left behind.
    try {
      const summary = await cleanup(createPort(createClient()));
      return Response.json(summary, {
        status: summary.failed > 0 ? 500 : 200,
        headers: { "cache-control": "no-store" },
      });
    } catch (error) {
      logger.error("Adoption upload cleanup failed", error);
      return Response.json(
        { error: "adoption_upload_cleanup_failed" },
        { status: 500, headers: { "cache-control": "no-store" } },
      );
    }
  };
}

const handleCleanup = createAdoptionUploadCleanupHandler();

export const Route = createFileRoute("/api/jobs/adoption-uploads")({
  server: {
    handlers: {
      GET: ({ request }) => handleCleanup(request),
    },
  },
});
