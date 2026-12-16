import { createFileRoute } from "@tanstack/react-router";

import { createLiveAdminSessionBff } from "../../../../lib/admin/sessionSupabase.server";

export const Route = createFileRoute("/api/admin/session/bootstrap")({
  server: {
    handlers: {
      POST: async ({ request }) => createLiveAdminSessionBff().bootstrap({ request }),
    },
  },
});
