import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { AdminLanguageProvider } from "../../components/admin/adminI18n";
import { safeAdminRedirect } from "../../lib/admin/loginRedirect";
import { NO_ADMIN_ACCESS_LOGIN_REASON, type AdminLoginReason } from "../../lib/admin/session";
import { logoutAdminSession } from "../../lib/admin/sessionMemory";
import { completeSignIn } from "../../lib/admin/signInFlow";
import { AdminLoginContent } from "./-loginContent";

// The form itself (and its call to loginAdminSession) lives in ./-loginContent. Nothing but
// `Route` is exported here, so the page stays in its own lazily loaded chunk.

type AdminLoginSearch = {
  passwordReset?: "success";
  redirect?: string;
  reason?: AdminLoginReason;
};

export const Route = createFileRoute("/admin/login")({
  validateSearch: (search: Record<string, unknown>): AdminLoginSearch => ({
    passwordReset: search.passwordReset === "success" ? "success" : undefined,
    redirect: safeAdminRedirect(search.redirect) ?? undefined,
    reason:
      search.reason === NO_ADMIN_ACCESS_LOGIN_REASON ? NO_ADMIN_ACCESS_LOGIN_REASON : undefined,
  }),
  component: AdminLoginPage,
});

function AdminLoginPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const search = Route.useSearch();

  function goAfterSignIn() {
    return completeSignIn({
      queryClient,
      redirectParam: search.redirect,
      push: (path) => router.history.push(path),
      signOut: () => logoutAdminSession(),
    });
  }

  return (
    <AdminLanguageProvider>
      <AdminLoginContent
        passwordResetSuccess={search.passwordReset === "success"}
        noAdminAccess={search.reason === NO_ADMIN_ACCESS_LOGIN_REASON}
        onSignedIn={goAfterSignIn}
      />
    </AdminLanguageProvider>
  );
}
