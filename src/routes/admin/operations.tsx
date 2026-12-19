import { createFileRoute } from "@tanstack/react-router";

import { AdminLayout } from "../../components/admin/AdminLayout";
import { BulkOperationsPage } from "../../components/admin/operations/BulkOperationsPage";
import { requireAdminPageAccess } from "../../lib/admin/pageAccess";

export const Route = createFileRoute("/admin/operations")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("taskOverview", context.queryClient);
  },
  component: AdminOperationsPage,
});

function AdminOperationsPage() {
  return (
    <AdminLayout activeSection="tasks">
      <BulkOperationsPage />
    </AdminLayout>
  );
}
