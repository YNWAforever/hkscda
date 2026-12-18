import { createFileRoute, useRouterState } from "@tanstack/react-router";

import { CaseList } from "../../../components/admin/adoptions/CaseList";
import { CaseFocus } from "../../../components/admin/adoptions/CaseFocus";
import { caseFocusQueueFromSearch } from "../../../lib/adoptions/caseFocus";

export const Route = createFileRoute("/admin/applications/")({
  component: AdminApplicationsIndexPage,
});

function AdminApplicationsIndexPage() {
  const search = useRouterState({ select: (state) => state.location.searchStr });
  const queue = caseFocusQueueFromSearch(search, ["unassigned"]);
  return queue ? <CaseFocus queue={queue} /> : <CaseList />;
}
