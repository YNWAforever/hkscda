import { createFileRoute } from "@tanstack/react-router";

import { AdminLayout } from "../../../components/admin/AdminLayout";
import { ContentLibraryHub } from "../../../components/admin/content/ContentWorkspaceHub";
import { requireAdminPageAccess } from "../../../lib/admin/pageAccess";

export const Route = createFileRoute("/admin/content/library")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("contentManagement", context.queryClient);
  },
  component: AdminContentLibraryPage,
});

function AdminContentLibraryPage() {
  return (
    <AdminLayout activeSection="content">
      <ContentLibraryHub />
    </AdminLayout>
  );
}
