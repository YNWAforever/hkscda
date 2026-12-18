import { createFileRoute, useRouterState } from "@tanstack/react-router";

import { AdminLayout } from "../../../components/admin/AdminLayout";
import { CaseFocus } from "../../../components/admin/adoptions/CaseFocus";
import { TaskCenter } from "../../../components/admin/adoptions/TaskCenter";
import { caseFocusQueueFromSearch } from "../../../lib/adoptions/caseFocus";
import { requireAdminPageAccess } from "../../../lib/admin/pageAccess";

export const Route = createFileRoute("/admin/coordinator/tasks")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("coordinatorTasks", context.queryClient);
  },
  component: CoordinatorTasksPage,
});

function CoordinatorTasksPage() {
  const search = useRouterState({ select: (state) => state.location.searchStr });
  const queue = caseFocusQueueFromSearch(search, ["overdue"]);
  return (
    <AdminLayout activeSection="applications">
      {queue ? <CaseFocus queue={queue} /> : <TaskCenter />}
    </AdminLayout>
  );
}
