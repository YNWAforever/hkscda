import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { fetchAdminJson } from "../../../lib/admin/http";
import { AdminLayout } from "../../../components/admin/AdminLayout";
import { requireAdminPageAccess } from "../../../lib/admin/pageAccess";
import type { Animal } from "../../../types/animal";
import { EditAnimalContent } from "./-editAnimalContent";
import { animalEditorSearch } from "../../../lib/animals/adminListState";

export const Route = createFileRoute("/admin/animals/$id/edit")({
  ssr: false,
  validateSearch: animalEditorSearch,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("animals", context.queryClient);
  },
  component: EditAnimalPage,
});

function EditAnimalPage() {
  const { id } = Route.useParams();
  const returnSearch = Route.useSearch();
  const requestedPanel = useRouterState({ select: (state) => state.location.hash });

  const {
    data: animal,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["admin-animal", id],
    queryFn: async () => {
      const data = await fetchAdminJson<{ animal: Animal | null }>(
        "/api/admin/animals/publication/",
        { method: "POST", body: JSON.stringify({ kind: "read", animal_id: id }) },
      );
      return data.animal;
    },
  });

  return (
    <AdminLayout
      activeSection={returnSearch.section ?? animal?.type ?? "cat"}
      recordName={animal?.name}
    >
      <EditAnimalContent
        returnSearch={returnSearch}
        requestedPanel={requestedPanel}
        animal={animal}
        isLoading={isLoading}
        error={error}
        onRetry={() => void refetch()}
      />
    </AdminLayout>
  );
}
