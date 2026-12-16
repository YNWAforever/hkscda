import { jsonResponse, withErrors } from "./shared.server";
import { measureRequestStage } from "../../operations/requestTiming.server";
import type {
  AdoptionCoordinatorService,
  CoordinatorAuthorizer,
  HandlerContext,
} from "./shared.server";
import type { CoordinatorReferenceResult } from "../types";

export type AnimalLookupService = Pick<
  AdoptionCoordinatorService,
  "listMatchableAnimals" | "listAnimalPositions" | "listArrivalSources" | "listStatuses"
>;

function settledResult<T>(result: PromiseSettledResult<T>): CoordinatorReferenceResult<T> {
  return result.status === "fulfilled"
    ? { ok: true, data: result.value }
    : { ok: false, error: "Could not process coordinator request" };
}

export function createAnimalLookupHandlers({
  requireCoordinator,
  service,
}: {
  requireCoordinator: CoordinatorAuthorizer;
  service: AnimalLookupService;
}): {
  listMatchableAnimals(context: HandlerContext): Promise<Response>;
  listAnimalPositions(context: HandlerContext): Promise<Response>;
  listArrivalSources(context: HandlerContext): Promise<Response>;
  getCoordinatorReferenceData(context: HandlerContext): Promise<Response>;
} {
  return {
    listMatchableAnimals({ request }: HandlerContext) {
      return withErrors(async () => {
        await requireCoordinator(request);
        return jsonResponse({ animals: await service.listMatchableAnimals() });
      });
    },

    listAnimalPositions({ request }: HandlerContext) {
      return withErrors(async () => {
        await requireCoordinator(request);
        return jsonResponse({ positions: await service.listAnimalPositions() });
      });
    },

    listArrivalSources({ request }: HandlerContext) {
      return withErrors(async () => {
        await requireCoordinator(request);
        return jsonResponse({ arrivalSources: await service.listArrivalSources() });
      });
    },

    getCoordinatorReferenceData({ request }: HandlerContext) {
      return withErrors(async () => {
        await requireCoordinator(request);
        const [positions, arrivalSources, statuses] = await measureRequestStage("rpc", () =>
          Promise.allSettled([
            service.listAnimalPositions(),
            service.listArrivalSources(),
            service.listStatuses(),
          ]),
        );
        return jsonResponse({
          positions: settledResult(positions),
          arrivalSources: settledResult(arrivalSources),
          statuses: settledResult(statuses),
        });
      });
    },
  };
}
