import { createFileRoute } from "@tanstack/react-router";

import { AdminLayout } from "../../components/admin/AdminLayout";
import { SetupHealthPage } from "../../components/admin/setup/SetupHealthPage";
import { requireAdminPageAccess } from "../../lib/admin/pageAccess";
import { setupHealthQueryOptions } from "../../lib/admin/setupHealthQuery";

export const Route = createFileRoute("/admin/setup")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    const admin = await requireAdminPageAccess("setupHealth", context.queryClient);
    void context.queryClient.prefetchQuery(setupHealthQueryOptions(admin));
  },
  component: AdminSetupPage,
});

function AdminSetupPage() {
  return (
    <AdminLayout activeSection="access">
      <SetupHealthPage />
    </AdminLayout>
  );
}
