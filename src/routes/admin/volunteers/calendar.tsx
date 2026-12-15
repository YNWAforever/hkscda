import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { VolunteerAdminShell } from "../../../components/admin/VolunteerAdminShell";
import { AdminRouteFallback } from "../../../components/admin/AdminRouteFallback";

const VolunteerCalendar = lazy(() =>
  import("../../../components/admin/volunteers/VolunteerCalendar").then((module) => ({
    default: module.VolunteerCalendar,
  })),
);
export const Route = createFileRoute("/admin/volunteers/calendar")({
  ssr: false,
  // The /admin/volunteers parent checks this same area on every navigation.
  component: () => (
    <VolunteerAdminShell>
      <Suspense fallback={<AdminRouteFallback />}>
        <VolunteerCalendar />
      </Suspense>
    </VolunteerAdminShell>
  ),
});
