import { createFileRoute } from "@tanstack/react-router";

import { AdminLayout } from "../../components/admin/AdminLayout";
import { TaskOverviewPage } from "../../components/admin/operations/TaskOverview";
import { requireAdminPageAccess } from "../../lib/admin/pageAccess";
import { taskOverviewQueryOptions } from "../../lib/operations/taskOverviewQuery";

export const Route = createFileRoute("/admin/tasks")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    const admin = await requireAdminPageAccess("taskOverview", context.queryClient);
    void context.queryClient.prefetchQuery(taskOverviewQueryOptions(admin));
  },
  component: AdminTasksPage,
});

function AdminTasksPage() {
  return (
    <AdminLayout activeSection="tasks">
      <TaskOverviewPage />
    </AdminLayout>
  );
}
