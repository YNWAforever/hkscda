import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { AdminLayout } from "../../components/admin/AdminLayout";
import { SponsorshipsContent } from "./-sponsorshipsContent";
import { requireAdminPageAccess } from "../../lib/admin/pageAccess";

export const Route = createFileRoute("/admin/sponsorships")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("sponsorshipRead", context.queryClient);
  },
  component: AdminSponsorshipsPage,
});

function AdminSponsorshipsPage() {
  const search = useRouterState({ select: (state) => state.location.searchStr });
  const focusProof = new URLSearchParams(search).get("backlog") === "proof";
  return (
    <AdminLayout activeSection="payments">
      <SponsorshipsContent focusProof={focusProof} />
    </AdminLayout>
  );
}
