import { createFileRoute } from "@tanstack/react-router";

import { AdminLayout } from "../../../components/admin/AdminLayout";
import { ContentPagesHub } from "../../../components/admin/content/ContentWorkspaceHub";
import { requireAdminPageAccess } from "../../../lib/admin/pageAccess";

export const Route = createFileRoute("/admin/content/pages")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("contentManagement", context.queryClient);
  },
  component: AdminContentPagesPage,
});

function AdminContentPagesPage() {
  return (
    <AdminLayout activeSection="content">
      <ContentPagesHub />
    </AdminLayout>
  );
}
