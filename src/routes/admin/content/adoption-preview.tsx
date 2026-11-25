import { createFileRoute } from "@tanstack/react-router";

import { AdminLanguageProvider } from "../../../components/admin/adminI18n";
import { requireAdminPageAccess } from "../../../lib/admin/pageAccess";
import { AdoptionInstructionsPreview } from "./-adoptionPreviewContent";

export const Route = createFileRoute("/admin/content/adoption-preview")({
  ssr: false,
  beforeLoad: ({ context }) => requireAdminPageAccess("contentManagement", context.queryClient),
  component: AdoptionInstructionsPreviewPage,
});

/**
 * The preview opens in a tab of its own, outside the admin layout, so it mounts its own language
 * provider to follow the language the admin chose.
 */
function AdoptionInstructionsPreviewPage() {
  return (
    <AdminLanguageProvider>
      <AdoptionInstructionsPreview />
    </AdminLanguageProvider>
  );
}
