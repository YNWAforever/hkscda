import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { AdminLanguageProvider } from "../../../components/admin/adminI18n";
import { AdminDashboardContent } from "../../../routes/admin/-dashboardContent";
import { adminListSearchSchema, parseAdminListSearch } from "../../animals/adminListState";
import { parseSearchValidator } from "../../parseSearchValidator";
import { seedAdminSessionForTests } from "../sessionMemory";

// The admin session BFF keeps the access token in memory; seed the account the old
// `supabase.auth.getSession` fixture named so the dashboard boots without a /refresh request.
seedAdminSessionForTests({ accessToken: "synthetic-only", authUserId: "synthetic-user" });

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
client.setQueryData(["admin-me"], {
  admin: { id: "synthetic-admin", authUserId: "synthetic-user", role: "admin" },
});
function Fixture() {
  const search = adminListSearchSchema.parse(root.useSearch());
  const navigate = root.useNavigate();
  return (
    <QueryClientProvider client={client}>
      <AdminLanguageProvider initialLanguage="en">
        <button onClick={() => void navigate({ search: { ...search, q: "restored" } })}>
          Restore bookmarked search
        </button>
        <AdminDashboardContent
          section={search.section}
          search={search}
          onSearchChange={(next) => void navigate({ search: next })}
        />
      </AdminLanguageProvider>
    </QueryClientProvider>
  );
}
// Hold the real router's async beforeLoad until the browser test releases it.
let navigationGate: Promise<void> | undefined;
window.addEventListener("fixture:hold-navigation", () => {
  delete document.documentElement.dataset.pendingSearch;
  navigationGate = new Promise((resolve) => {
    window.addEventListener(
      "fixture:release-navigation",
      () => {
        navigationGate = undefined;
        resolve();
      },
      { once: true },
    );
  });
});
const root = createRootRoute({
  validateSearch: parseSearchValidator(parseAdminListSearch),
  beforeLoad: async ({ search }) => {
    if (navigationGate) {
      document.documentElement.dataset.pendingSearch = JSON.stringify(search);
      await navigationGate;
    }
  },
  component: Fixture,
});
const router = createRouter({ routeTree: root });
createRoot(document.querySelector("#root")!).render(<RouterProvider router={router} />);
