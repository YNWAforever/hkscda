import type { AnimalMatchSummary, SuccessfulAdoption } from "../../../lib/adoptions/types";
import { findApprovedMatches } from "./caseWorkflowLogic";

type PlacementSource = {
  successfulAdoption: SuccessfulAdoption | null;
  successfulAdoptions?: SuccessfulAdoption[];
};

/** Every placement recorded on a case, returned ones included. */
export function casePlacements(source: PlacementSource): SuccessfulAdoption[] {
  return (
    source.successfulAdoptions ?? (source.successfulAdoption ? [source.successfulAdoption] : [])
  );
}

/** The placements still in force: a returned animal's placement no longer counts. */
export function activePlacements(placements: SuccessfulAdoption[]): SuccessfulAdoption[] {
  return placements.filter((placement) => !placement.returnedAt);
}

/**
 * A case is finalised while it holds an unreturned placement. That is the rule the
 * database applies: change_adoption_case_status, finalize_successful_adoption and the
 * animal_match create branch refuse only when such a placement exists
 * (migration 20261129130000_returned_adoption_releases_case.sql).
 */
export function isCaseFinalized(placements: SuccessfulAdoption[]): boolean {
  return activePlacements(placements).length > 0;
}

export type CaseFinalizationSummary =
  | { finalized: false }
  | {
      finalized: true;
      /** The approval date recorded when the case was finalised (the earliest, for a joint adoption). */
      finalizedOn: string;
      caseNumbers: string[];
      animalNames: string[];
      approvedMatches: AnimalMatchSummary[];
    };

/** What the read-only view of a finalised case shows, or that the case is not finalised. */
export function caseFinalizationSummary(
  source: PlacementSource & { matches: AnimalMatchSummary[] },
): CaseFinalizationSummary {
  const active = activePlacements(casePlacements(source));
  if (active.length === 0) return { finalized: false };

  const finalizedOn = active
    .map((placement) => placement.approvalDate)
    .sort((left, right) => left.localeCompare(right))[0];
  const animalIds = new Set(active.map((placement) => placement.animalId));
  const approved = findApprovedMatches(source.matches);
  const placedMatches = approved.filter((match) => animalIds.has(match.animalId));

  return {
    finalized: true,
    finalizedOn,
    caseNumbers: [...new Set(active.map((placement) => placement.caseNumber))],
    animalNames: active.map(
      (placement) =>
        placement.animalName ||
        source.matches.find((match) => match.animalId === placement.animalId)?.animalName ||
        placement.animalId,
    ),
    approvedMatches: placedMatches.length ? placedMatches : approved,
  };
}
