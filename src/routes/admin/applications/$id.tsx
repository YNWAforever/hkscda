import { createFileRoute } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";

import { AdoptionCaseWorkflow } from "../../../components/admin/adoptions/AdoptionCaseWorkflow";
import { CaseDetail } from "../../../components/admin/adoptions/CaseDetail";

function subscribeToLocation() {
  return () => {};
}

function guidedCaseSnapshot() {
  return new URLSearchParams(window.location.search).get("workflow") === "case";
}

export const Route = createFileRoute("/admin/applications/$id")({
  component: AdminApplicationDetailPage,
});

function AdminApplicationDetailPage() {
  const { id } = Route.useParams();
  const guided = useSyncExternalStore(subscribeToLocation, guidedCaseSnapshot, () => false);

  return guided ? <AdoptionCaseWorkflow caseId={id} /> : <CaseDetail caseId={id} />;
}
