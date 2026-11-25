import { createFileRoute } from "@tanstack/react-router";

import { AdminLayout } from "../../components/admin/AdminLayout";
import { requireSignedInAdminIdentity } from "../../lib/admin/pageAccess";
import { AccessDeniedContent } from "./-accessDeniedContent";

export const Route = createFileRoute("/admin/access-denied")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    await requireSignedInAdminIdentity(context.queryClient);
  },
  component: AdminAccessDeniedPage,
});

function AdminAccessDeniedPage() {
  return (
    <AdminLayout activeSection="access">
      <AccessDeniedContent />
    </AdminLayout>
  );
}
