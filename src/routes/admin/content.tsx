import { createFileRoute, Outlet, useRouterState } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

import { AdminLayout } from "../../components/admin/AdminLayout";
import { AdminRouteFallback } from "../../components/admin/AdminRouteFallback";
import { parseContentListSearch } from "../../components/admin/content/contentListSearch";
import { requireAdminPageAccess } from "../../lib/admin/pageAccess";

const ContentManagement = lazy(() =>
  import("../../components/admin/content/ContentManagement").then((module) => ({
    default: module.ContentManagement,
  })),
);

export const Route = createFileRoute("/admin/content")({
  ssr: false,
  validateSearch: parseContentListSearch,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("contentManagement", context.queryClient);
  },
  component: AdminContentPage,
});

function AdminContentPage() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  if (pathname !== "/admin/content" && pathname !== "/admin/content/") return <Outlet />;

  return (
    <AdminLayout activeSection="content">
      <AdminContentPlaceholder />
    </AdminLayout>
  );
}

function AdminContentPlaceholder() {
  return (
    <Suspense fallback={<AdminRouteFallback />}>
      <ContentManagement />
    </Suspense>
  );
}
