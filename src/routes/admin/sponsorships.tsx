import { createFileRoute } from "@tanstack/react-router";
import { AdminLayout } from "../../components/admin/AdminLayout";
import { SponsorshipsContent } from "./-sponsorshipsContent";
import { requireAdminPageAccess } from "../../lib/admin/pageAccess";

export const Route = createFileRoute("/admin/sponsorships")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("sponsorshipRead", context.queryClient);
  },
  component: () => (
    <AdminLayout activeSection="payments">
      <SponsorshipsContent />
    </AdminLayout>
  ),
});
