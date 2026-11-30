import { createFileRoute } from "@tanstack/react-router";

import { AdminLayout } from "../../../components/admin/AdminLayout";
import { PartnerLogosManagement } from "../../../components/admin/site/PartnerLogosManagement";
import { requireAdminPageAccess } from "../../../lib/admin/pageAccess";

export const Route = createFileRoute("/admin/site/partner-logos")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("contentManagement", context.queryClient);
  },
  component: AdminPartnerLogosPage,
});

function AdminPartnerLogosPage() {
  return (
    <AdminLayout activeSection="content">
      <PartnerLogosManagement />
    </AdminLayout>
  );
}
