import { createFileRoute } from "@tanstack/react-router";

import { AdminLayout } from "../../../components/admin/AdminLayout";
import { AnimalPipeline } from "../../../components/admin/adoptions/AnimalPipeline";
import { requireAdminPageAccess } from "../../../lib/admin/pageAccess";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const positionPattern =
  /^(all|none|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const pick = (value: unknown, allowed: readonly string[]) =>
  typeof value === "string" && allowed.includes(value) ? value : undefined;

type CoordinatorAnimalsSearch = {
  animalId?: string;
  status?: string;
  type?: string;
  adoptable?: string;
  supportPool?: string;
  positionId?: string;
  groupBy?: string;
  pageSize?: string;
  page?: number;
};

function parseCoordinatorAnimalsSearch(input: unknown): CoordinatorAnimalsSearch {
  const value =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  const page = Number(value.page);
  const result: CoordinatorAnimalsSearch = {};
  if (typeof value.animalId === "string" && uuidPattern.test(value.animalId)) {
    result.animalId = value.animalId;
  }
  const status = pick(value.status, ["all", "available", "adopted", "fostered"]);
  const type = pick(value.type, ["all", "cat", "dog", "sponsor"]);
  const adoptable = pick(value.adoptable, ["all", "adoptable", "not_adoptable"]);
  const supportPool = pick(value.supportPool, ["all", "inside", "outside"]);
  const positionId =
    typeof value.positionId === "string" && positionPattern.test(value.positionId)
      ? value.positionId
      : undefined;
  const groupBy = pick(value.groupBy, ["status", "position"]);
  const pageSize = pick(value.pageSize, ["10", "25", "50"]);
  if (status) result.status = status;
  if (type) result.type = type;
  if (adoptable) result.adoptable = adoptable;
  if (supportPool) result.supportPool = supportPool;
  if (positionId) result.positionId = positionId;
  if (groupBy) result.groupBy = groupBy;
  if (pageSize) result.pageSize = pageSize;
  if (Number.isSafeInteger(page) && page >= 1 && page <= 100000) result.page = page;
  return result;
}

export const Route = createFileRoute("/admin/coordinator/animals")({
  validateSearch: parseCoordinatorAnimalsSearch,
  ssr: false,
  beforeLoad: async ({ context }) => {
    await requireAdminPageAccess("animals", context.queryClient);
  },
  component: CoordinatorAnimalsPage,
});

function CoordinatorAnimalsPage() {
  const { animalId } = Route.useSearch();

  return (
    <AdminLayout activeSection="applications">
      <AnimalPipeline initialAnimalId={animalId} />
    </AdminLayout>
  );
}
