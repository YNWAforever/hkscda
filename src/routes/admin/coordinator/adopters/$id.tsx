import { createFileRoute, notFound } from "@tanstack/react-router";

import { AdminLayout } from "../../../../components/admin/AdminLayout";
import { AdopterDetail } from "../../../../components/admin/adoptions/AdopterDetail";
import { requireAdminPageAccess } from "../../../../lib/admin/pageAccess";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parseAdopterParams(params: Record<string, unknown>) {
  const id = params.id;
  if (typeof id !== "string" || !uuidPattern.test(id)) throw notFound();
  return { id };
}

export const Route = createFileRoute("/admin/coordinator/adopters/$id")({
  parseParams: parseAdopterParams,
  ssr: false,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("adopters", context.queryClient);
  },
  component: CoordinatorAdopterDetailPage,
});

function CoordinatorAdopterDetailPage() {
  const { id } = Route.useParams();
  return (
    <AdminLayout activeSection="applications">
      <AdopterDetail adopterId={id} />
    </AdminLayout>
  );
}
