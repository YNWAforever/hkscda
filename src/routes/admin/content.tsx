import { createFileRoute, Outlet, useRouterState } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

import { AdminLayout } from "../../components/admin/AdminLayout";
import { AdminRouteFallback } from "../../components/admin/AdminRouteFallback";
import {
  isContentDraftBacklog,
  isContentTimingReview,
  parseContentListSearch,
} from "../../components/admin/content/contentListSearch";
import { requireAdminPageAccess } from "../../lib/admin/pageAccess";

const ContentManagement = lazy(() =>
  import("../../components/admin/content/ContentManagement").then((module) => ({
    default: module.ContentManagement,
  })),
);
const ContentTimingQueue = lazy(() =>
  import("../../components/admin/content/ContentTimingQueue").then((module) => ({
    default: module.ContentTimingQueue,
  })),
);
const ExpiredBacklog = lazy(() =>
  import("../../components/admin/content/ExpiredBacklog").then((module) => ({
    default: module.ExpiredBacklog,
  })),
);
const ContentDraftBacklog = lazy(() =>
  import("../../components/admin/content/ContentDraftBacklog").then((module) => ({
    default: module.ContentDraftBacklog,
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
  const search = Route.useSearch();
  return (
    <Suspense fallback={<AdminRouteFallback />}>
      {isContentDraftBacklog(search) ? (
        <ContentDraftBacklog />
      ) : isContentTimingReview(search.quality) ? (
        search.backlog === "content" ? (
          <ExpiredBacklog quality={search.quality} />
        ) : (
          <ContentTimingQueue quality={search.quality} search={search} />
        )
      ) : (
        <ContentManagement />
      )}
    </Suspense>
  );
}
