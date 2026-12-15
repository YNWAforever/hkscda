import { createFileRoute } from "@tanstack/react-router";

import { AdminLayout } from "../../../components/admin/AdminLayout";
import { AdoptionGuideReleaseManagement } from "../../../components/admin/content/AdoptionGuideReleaseManagement";
import { requireAdminPageAccess } from "../../../lib/admin/pageAccess";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parseAdoptionGuideSearch(input: unknown) {
  const value =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  return typeof value.releaseId === "string" && uuidPattern.test(value.releaseId)
    ? { releaseId: value.releaseId }
    : {};
}

export const Route = createFileRoute("/admin/content/adoption-guides")({
  validateSearch: parseAdoptionGuideSearch,
  ssr: false,
  beforeLoad: ({ context }) => requireAdminPageAccess("contentManagement", context.queryClient),
  component: AdminAdoptionGuideReleasesPage,
});

function AdminAdoptionGuideReleasesPage() {
  const { releaseId } = Route.useSearch();
  return (
    <AdminLayout activeSection="content">
      <AdoptionGuideReleaseManagement initialReleaseId={releaseId} />
    </AdminLayout>
  );
}
