import { createFileRoute } from "@tanstack/react-router";

import { AdminLayout } from "../../../components/admin/AdminLayout";
import { AnimalPipeline } from "../../../components/admin/adoptions/AnimalPipeline";
import { requireAdminPageAccess } from "../../../lib/admin/pageAccess";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parseCoordinatorAnimalsSearch(input: unknown) {
  const value =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  return typeof value.animalId === "string" && uuidPattern.test(value.animalId)
    ? { animalId: value.animalId }
    : {};
}

export const Route = createFileRoute("/admin/coordinator/animals")({
  validateSearch: parseCoordinatorAnimalsSearch,
  ssr: false,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("animals", context.queryClient);
  },
  component: CoordinatorAnimalsPage,
});

function CoordinatorAnimalsPage() {
  const { animalId } = Route.useSearch();

  return (
    <AdminLayout activeSection="applications">
      <AnimalPipeline initialAnimalId={animalId} />
    </AdminLayout>
  );
}
