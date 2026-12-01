import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MediaRepairQueue } from "../../src/components/admin/MediaRepairQueue";
import { AdminLanguageProvider } from "../../src/components/admin/adminI18n";
import { seedAdminSessionForTests } from "../../src/lib/admin/sessionMemory";
import "../../src/styles.css";

seedAdminSessionForTests();
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
createRoot(document.getElementById("root")!).render(
  <main className="public-container py-8">
    <QueryClientProvider client={client}>
      <AdminLanguageProvider>
        <MediaRepairQueue />
      </AdminLanguageProvider>
    </QueryClientProvider>
  </main>,
);
