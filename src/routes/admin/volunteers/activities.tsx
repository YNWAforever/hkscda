import { createFileRoute, redirect } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { VolunteerAdminShell } from "../../../components/admin/VolunteerAdminShell";
import { AdminRouteFallback } from "../../../components/admin/AdminRouteFallback";
import { buildLegacyPendingHref } from "../../../components/admin/volunteers/activityReturnState";

const VolunteerActivityWorkspace = lazy(() =>
  import("../../../components/admin/volunteers/VolunteerActivityWorkspace").then((module) => ({
    default: module.VolunteerActivityWorkspace,
  })),
);
export const Route = createFileRoute("/admin/volunteers/activities")({
  ssr: false,
  // The /admin/volunteers parent checks this same area on every navigation.
  beforeLoad: ({ location }) => {
    if (new URLSearchParams(location.searchStr).get("registration_status") === "pending")
      throw redirect({ href: buildLegacyPendingHref(new URLSearchParams(location.searchStr)) });
  },
  component: () => (
    <VolunteerAdminShell>
      <Suspense fallback={<AdminRouteFallback />}>
        <VolunteerActivityWorkspace />
      </Suspense>
    </VolunteerAdminShell>
  ),
});
