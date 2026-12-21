import { createFileRoute, useLocation } from "@tanstack/react-router";
import { CONTENT_SOURCE_FIELD_ID } from "../../../components/admin/content/contentAdminLogic";

import { AdminLayout } from "../../../components/admin/AdminLayout";
import { ContentEditor } from "../../../components/admin/content/ContentEditor";
import { requireAdminPageAccess } from "../../../lib/admin/pageAccess";
import { useRecordListActor } from "../../../lib/admin/recordListContext";

export const Route = createFileRoute("/admin/content/$id")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("contentManagement", context.queryClient);
  },
  component: AdminContentEditorPage,
});

function AdminContentEditorPage() {
  const { id } = Route.useParams();
  const search = Route.useSearch();
  const target = useLocation({ select: (location) => location.hash });
  const recordListActorId = useRecordListActor();

  return (
    <AdminLayout activeSection="content">
      <ContentEditor
        key={id}
        contentId={id}
        returnSearch={search}
        recordListActorId={recordListActorId}
        focusSource={target === CONTENT_SOURCE_FIELD_ID}
        reviewTarget={target}
      />
    </AdminLayout>
  );
}
