import { createFileRoute } from "@tanstack/react-router";

import { AdminLayout } from "../../../components/admin/AdminLayout";
import { ContentSiteHub } from "../../../components/admin/content/ContentWorkspaceHub";
import { requireAdminPageAccess } from "../../../lib/admin/pageAccess";

export const Route = createFileRoute("/admin/content/site")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("contentManagement", context.queryClient);
  },
  component: AdminContentSitePage,
});

function AdminContentSitePage() {
  return (
    <AdminLayout activeSection="content">
      <ContentSiteHub />
    </AdminLayout>
  );
}
