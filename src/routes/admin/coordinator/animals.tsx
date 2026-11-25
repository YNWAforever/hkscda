import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { searchValidator } from "../../../lib/searchValidator";

import { AdminLayout } from "../../../components/admin/AdminLayout";
import { AnimalPipeline } from "../../../components/admin/adoptions/AnimalPipeline";
import { requireAdminPageAccess } from "../../../lib/admin/pageAccess";

const searchSchema = z.object({
  // A malformed id is dropped here rather than sent to the pipeline API (which answers 400).
  animalId: z.string().uuid().optional().catch(undefined),
});

export const Route = createFileRoute("/admin/coordinator/animals")({
  validateSearch: searchValidator(searchSchema),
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
