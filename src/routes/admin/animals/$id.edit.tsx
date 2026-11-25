import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { fetchAdminJson } from "../../../lib/admin/http";
import { AdminLayout } from "../../../components/admin/AdminLayout";
import { requireAdminPageAccess } from "../../../lib/admin/pageAccess";
import type { Animal } from "../../../types/animal";
import { EditAnimalContent } from "./-editAnimalContent";

export const Route = createFileRoute("/admin/animals/$id/edit")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("animals", context.queryClient);
  },
  component: EditAnimalPage,
});

function EditAnimalPage() {
  const { id } = Route.useParams();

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
      activeSection={(animal?.type ?? "cat") as "cat" | "dog" | "sponsor" | "applications"}
      recordName={animal?.name}
    >
      <EditAnimalContent
        animal={animal}
        isLoading={isLoading}
        error={error}
        onRetry={() => void refetch()}
      />
    </AdminLayout>
  );
}
