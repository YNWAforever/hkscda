import { createFileRoute } from "@tanstack/react-router";

import { AdminLayout } from "../../../components/admin/AdminLayout";
import { SupporterDetail } from "../../../components/admin/crm/SupporterDetail";
import { requireAdminPageAccess } from "../../../lib/admin/pageAccess";
import { useRecordListActor } from "../../../lib/admin/recordListContext";

export const Route = createFileRoute("/admin/supporters/$id")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("supporters", context.queryClient);
  },
  component: AdminSupporterDetailPage,
});

function AdminSupporterDetailPage() {
  const { id } = Route.useParams();
  const recordListActorId = useRecordListActor();

  return (
    <AdminLayout activeSection="supporters">
      <SupporterDetail supporterId={id} recordListActorId={recordListActorId} />
    </AdminLayout>
  );
}
