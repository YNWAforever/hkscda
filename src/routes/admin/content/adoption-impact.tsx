import { createFileRoute } from "@tanstack/react-router";

import { AdminLayout } from "../../../components/admin/AdminLayout";
import { AdoptionImpactManagement } from "../../../components/admin/content/AdoptionImpactManagement";
import { requireAdminPageAccess } from "../../../lib/admin/pageAccess";

export const Route = createFileRoute("/admin/content/adoption-impact")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("contentManagement", context.queryClient);
  },
  component: AdminAdoptionImpactPage,
});

function AdminAdoptionImpactPage() {
  return (
    <AdminLayout activeSection="content">
      <AdoptionImpactManagement />
    </AdminLayout>
  );
}
