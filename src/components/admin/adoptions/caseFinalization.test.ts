import { describe, expect, test } from "bun:test";

import type {
  AnimalMatchSummary,
  CoordinatorStatus,
  SuccessfulAdoption,
} from "../../../lib/adoptions/types";
import {
  activePlacements,
  caseFinalizationSummary,
  casePlacements,
  isCaseFinalized,
} from "./caseFinalization";

const approved: CoordinatorStatus = {
  id: "ms-2",
  category: "match",
  key: "approved",
  labelZh: "已批核",
  labelEn: "Approved",
  sortOrder: 1,
  color: "green",
  isActive: true,
  isSystem: true,
  isClosing: false,
  isFinal: true,
};

const placement = (overrides: Partial<SuccessfulAdoption> = {}): SuccessfulAdoption => ({
  id: "sa-1",
  caseNumber: "HK-2026-001",
  animalId: "a-1",
  animalName: null,
  supporterId: "sup-1",
  adopterProfileId: "ad-1",
  adoptionFeeCents: null,
  approvalDate: "2026-10-03",
  pickupDate: null,
  returnedAt: null,
  returnReason: null,
  ...overrides,
});

const match = (overrides: Partial<AnimalMatchSummary> = {}): AnimalMatchSummary => ({
  id: "m-1",
  animalId: "a-1",
  animalName: "Mochi",
  status: approved,
  isApproved: true,
  notes: null,
  ...overrides,
});

describe("case finalisation", () => {
  test("reads the placement list, or the single placement when the list is absent", () => {
    const one = placement();
    expect(casePlacements({ successfulAdoption: one })).toEqual([one]);
    expect(casePlacements({ successfulAdoption: null })).toEqual([]);
    expect(casePlacements({ successfulAdoption: one, successfulAdoptions: [] })).toEqual([]);
  });

  test("only an unreturned placement finalises the case, as the RPCs decide", () => {
    const returned = placement({ returnedAt: "2026-11-01T00:00:00Z" });
    expect(isCaseFinalized([])).toBe(false);
    expect(isCaseFinalized([returned])).toBe(false);
    expect(isCaseFinalized([returned, placement({ id: "sa-2" })])).toBe(true);
    expect(activePlacements([returned])).toEqual([]);
  });

  test("summarises the date, animals, case number and the approved match", () => {
    const summary = caseFinalizationSummary({
      successfulAdoption: null,
      successfulAdoptions: [
        placement({
          jointPosition: 2,
          approvalDate: "2026-10-04",
          animalId: "a-2",
          animalName: "Luna",
        }),
        placement({ id: "sa-2", jointPosition: 1 }),
      ],
      matches: [
        match(),
        match({ id: "m-2", animalId: "a-2", animalName: "Luna" }),
        match({ id: "m-3", animalId: "a-3", animalName: "Other", isApproved: false }),
      ],
    });
    expect(summary).toEqual({
      finalized: true,
      finalizedOn: "2026-10-03",
      caseNumbers: ["HK-2026-001"],
      // A placement without its own name takes the matched animal's.
      animalNames: ["Luna", "Mochi"],
      approvedMatches: [match(), match({ id: "m-2", animalId: "a-2", animalName: "Luna" })],
    });
    expect(caseFinalizationSummary({ successfulAdoption: null, matches: [match()] })).toEqual({
      finalized: false,
    });
  });
});
