import { searchValidator } from "../../lib/searchValidator";
import { createFileRoute } from "@tanstack/react-router";
import { adminListSearchSchema } from "../../lib/animals/adminListState";

import { AdminLayout } from "../../components/admin/AdminLayout";
import { getAdminAreaForLocation } from "../../lib/admin/access";
import { requireAdminPageAccess } from "../../lib/admin/pageAccess";
import { AdminDashboardContent } from "./-dashboardContent";

export const Route = createFileRoute("/admin/")({
  validateSearch: searchValidator(adminListSearchSchema),
  ssr: false,
  beforeLoad: async ({ context, search }) => {
    await requireAdminPageAccess(
      getAdminAreaForLocation({ pathname: "/admin", section: search.section }),
      context.queryClient,
    );
  },
  component: AdminDashboard,
});

function AdminDashboard() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <AdminLayout activeSection={search.section}>
      <AdminDashboardContent
        section={search.section}
        search={search}
        onSearchChange={(next) => void navigate({ search: next })}
      />
    </AdminLayout>
  );
}
