import { createFileRoute } from "@tanstack/react-router";
import { parseAdminListSearch } from "../../lib/animals/adminListState";
import { parseSearchValidator } from "../../lib/parseSearchValidator";

import { AdminLayout } from "../../components/admin/AdminLayout";
import { getAdminAreaForLocation } from "../../lib/admin/access";
import { requireAdminPageAccess } from "../../lib/admin/pageAccess";
import { PaymentsPanel } from "./-paymentsPanel";
import { AdminDashboardContent } from "./-dashboardContent";

export const Route = createFileRoute("/admin/")({
  validateSearch: parseSearchValidator(parseAdminListSearch),
  ssr: false,
  beforeLoad: async ({ context, search }) => {
    await requireAdminPageAccess(
      getAdminAreaForLocation({ pathname: "/admin", section: search.section }),
      context.queryClient,
    );
  },
  loaderDeps: ({ search }) => ({ section: search.section }),
  loader: async ({ deps }) => {
    // A payments deep link can target #delivery-jobs. Load the panel before router scroll restoration.
    if (deps.section === "payments") await PaymentsPanel.preload?.();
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
