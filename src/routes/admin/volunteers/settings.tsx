import { createFileRoute } from "@tanstack/react-router";
import { VolunteerAdminShell } from "../../../components/admin/VolunteerAdminShell";
import { VolunteerPolicySettings } from "../../../components/admin/volunteers/VolunteerPolicySettings";
import { requireAdminPageAccess } from "../../../lib/admin/pageAccess";
import { z } from "zod";
export const Route = createFileRoute("/admin/volunteers/settings")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({
    template: z
      .string()
      .regex(/^[a-z][a-z0-9_-]{0,79}$/)
      .safeParse(search.template).data,
    shift_date: z.iso.date().safeParse(search.shift_date).data,
  }),
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("volunteerPolicyManagement", context.queryClient);
  },
  component: Page,
});
function Page() {
  const { template, shift_date } = Route.useSearch();
  return (
    <VolunteerAdminShell>
      <VolunteerPolicySettings
        key={`${template}:${shift_date}`}
        startingTemplate={template}
        startingShiftDate={shift_date}
      />
    </VolunteerAdminShell>
  );
}
