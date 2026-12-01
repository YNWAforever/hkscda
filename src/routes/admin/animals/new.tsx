import { createFileRoute } from "@tanstack/react-router";
import { AdminLayout } from "../../../components/admin/AdminLayout";
import { AnimalForm } from "../../../components/admin/AnimalForm";
import { useAdminLanguage } from "../../../components/admin/adminI18n";
import { requireAdminPageAccess } from "../../../lib/admin/pageAccess";

export const Route = createFileRoute("/admin/animals/new")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { section?: "cat" | "dog" | "sponsor" } => ({
    section:
      search.section === "dog" || search.section === "cat" || search.section === "sponsor"
        ? search.section
        : undefined,
  }),
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("animals", context.queryClient);
  },
  component: NewAnimalPage,
});

function NewAnimalPage() {
  return (
    <AdminLayout activeSection={Route.useSearch().section ?? "cat"}>
      <NewAnimalContent />
    </AdminLayout>
  );
}

function NewAnimalContent() {
  const { copy } = useAdminLanguage();

  return (
    <div className="p-6 space-y-4">
      <h1 className="text-xl font-bold">{copy.form.addTitle}</h1>
      <AnimalForm section={Route.useSearch().section} />
    </div>
  );
}
