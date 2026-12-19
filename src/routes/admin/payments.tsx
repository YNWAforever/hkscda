import { createFileRoute } from "@tanstack/react-router";

import { AdminLayout } from "../../components/admin/AdminLayout";
import { PaymentsWorkspace } from "../../components/admin/donations/PaymentsWorkspace";
import { requireAdminPageAccess } from "../../lib/admin/pageAccess";

export const Route = createFileRoute("/admin/payments")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("payments", context.queryClient);
  },
  component: AdminPaymentsPage,
});

function AdminPaymentsPage() {
  return (
    <AdminLayout activeSection="payments">
      <PaymentsWorkspace />
    </AdminLayout>
  );
}
