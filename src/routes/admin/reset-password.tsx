import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AdminLanguageProvider } from "../../components/admin/adminI18n";
import { parseAdminSetPasswordIntent } from "../../lib/admin/passwordRecovery";
import { AdminResetPasswordController } from "./-resetPasswordContent";

export const Route = createFileRoute("/admin/reset-password")({
  // BUG-25: the invite link lands here with ?intent=invite so the page can say "set your
  // password" rather than "reset your password". Supabase appends the session hash after it.
  validateSearch: (search: Record<string, unknown>) => ({
    intent: search.intent === "invite" ? ("invite" as const) : undefined,
  }),
  component: AdminResetPasswordPage,
});

function AdminResetPasswordPage() {
  const navigate = useNavigate();
  const { intent: rawIntent } = Route.useSearch();

  return (
    <AdminLanguageProvider>
      <AdminResetPasswordController
        intent={parseAdminSetPasswordIntent(rawIntent)}
        onComplete={() => navigate({ to: "/admin/login", search: { passwordReset: "success" } })}
        onBack={() => navigate({ to: "/admin/login", search: {} })}
      />
    </AdminLanguageProvider>
  );
}
