import { describe, expect, test } from "bun:test";

import type { AnimalMatchSummary, CoordinatorStatus } from "../../../lib/adoptions/types";
import {
  buildCaseListSearchParams,
  buildFinalizationPayload,
  filterStatusesByCategory,
  findApprovedMatches,
  findDefaultAdoptedOutcomeStatus,
  findJointApprovedMatches,
  finalizationIssues,
  formatFallback,
  isBeforeHomeVisit,
} from "./caseWorkflowLogic";

describe("finalisation safeguards", () => {
  const form = {
    matchId: "match-1",
    outcomeStatusId: "outcome-1",
    caseNumber: "HK-2026-001",
    adoptionFeeHkd: "1200",
    approvalDate: "2026-12-10",
    pickupDate: "2026-12-12",
  };
  const today = "2026-12-10";

  test("a complete form with sensible dates has no issues", () => {
    expect(finalizationIssues(form, today)).toEqual([]);
    expect(finalizationIssues({ ...form, pickupDate: "" }, today)).toEqual([]);
    expect(finalizationIssues({ ...form, pickupDate: form.approvalDate }, today)).toEqual([]);
  });

  test("a pickup before approval is refused, in the issues and in the payload", () => {
    const early = { ...form, pickupDate: "2026-12-01" };
    expect(finalizationIssues(early, today)).toEqual(["pickupBeforeApproval"]);
    expect(buildFinalizationPayload(early)).toBeNull();
  });

  test("an approval date later than today is refused", () => {
    expect(finalizationIssues({ ...form, approvalDate: "2026-12-11" }, today)).toContain(
      "approvalDateInFuture",
    );
  });

  test("a fee that is not dollars and cents is named, not just a disabled button", () => {
    expect(finalizationIssues({ ...form, adoptionFeeHkd: "abc" }, today)).toEqual(["invalidFee"]);
    expect(finalizationIssues({ ...form, adoptionFeeHkd: "1200.505" }, today)).toEqual([
      "invalidFee",
    ]);
    expect(finalizationIssues({ ...form, adoptionFeeHkd: "" }, today)).toEqual([]);
  });

  test("missing case number and approval date are reported", () => {
    expect(finalizationIssues({ ...form, caseNumber: " ", approvalDate: "" }, today)).toEqual([
      "caseNumberMissing",
      "approvalDateMissing",
    ]);
  });

  test("only the stages before the home visit count as early", () => {
    for (const key of ["new", "screening", "contacted"]) expect(isBeforeHomeVisit(key)).toBe(true);
    for (const key of ["home_visit", "matching", "approved", null, undefined]) {
      expect(isBeforeHomeVisit(key)).toBe(false);
    }
  });
});

describe("case list search params", () => {
  test("builds an exact owner-user filter and drops it when no owner is chosen", () => {
    const ownerUser = "11111111-2222-4333-8444-555555555555";
    const params = buildCaseListSearchParams({ owner: "user", ownerUser, page: 1, pageSize: 25 });
    expect(params.get("owner")).toBe("user");
    expect(params.get("ownerUser")).toBe(ownerUser);
    const cleared = buildCaseListSearchParams({ owner: "all", ownerUser, page: 1, pageSize: 25 });
    expect(cleared.has("owner")).toBe(false);
    expect(cleared.has("ownerUser")).toBe(false);
  });
});

function status(overrides: Partial<CoordinatorStatus> = {}): CoordinatorStatus {
  return {
    id: "status-1",
    category: "adoption_case",
    key: "new",
    labelZh: "新個案",
    labelEn: "New",
    sortOrder: 1,
    color: "blue",
    isActive: true,
    isSystem: true,
    isClosing: false,
    isFinal: false,
    ...overrides,
  };
}

function match(overrides: Partial<AnimalMatchSummary> = {}): AnimalMatchSummary {
  return {
    id: "match-1",
    animalId: "animal-1",
    animalName: "Mochi",
    status: status({ category: "match", key: "suggested" }),
    isApproved: false,
    notes: null,
    ...overrides,
  };
}

describe("case workflow logic", () => {
  test("joint finalisation uses the approved rank-one anchor and requires one match per animal", () => {
    const approvedStatus = status({ category: "match", key: "approved", isFinal: true });
    const first = match({ id: "anchor", animalId: "a", isApproved: true, status: approvedStatus });
    const second = match({
      id: "partner",
      animalId: "b",
      isApproved: true,
      status: approvedStatus,
    });
    const unrelated = match({
      id: "unrelated",
      animalId: "c",
      isApproved: true,
      status: approvedStatus,
    });
    const pending = { ...second, status: { ...approvedStatus, isActive: false } };
    expect(
      findJointApprovedMatches(findApprovedMatches([second, unrelated, first]), ["a", "b"]),
    ).toEqual([first, second]);
    expect(
      findJointApprovedMatches(findApprovedMatches([first, unrelated, pending]), ["a", "b"]),
    ).toEqual([]);
    expect(
      findJointApprovedMatches(
        findApprovedMatches([first, second, { ...first, id: "duplicate" }]),
        ["a", "b"],
      ),
    ).toEqual([]);
  });
  test("builds case list search params with trimmed filters and pagination", () => {
    expect(
      buildCaseListSearchParams({
        q: "  Ada  ",
        statusId: "status-1",
        animalType: " cat ",
        openOnly: true,
        page: 2,
        pageSize: 50,
      }).toString(),
    ).toBe("q=Ada&statusId=status-1&animalType=cat&openOnly=true&page=2&pageSize=50");
  });

  test("omits blank case list filters and false open-only while keeping defaults", () => {
    expect(
      buildCaseListSearchParams({
        q: " ",
        statusId: "",
        animalType: " ",
        openOnly: false,
      }).toString(),
    ).toBe("page=1&pageSize=25");
  });

  test("filters active statuses by category in sort order", () => {
    const statuses = [
      status({ id: "closed", category: "adoption_case", labelZh: "結案", sortOrder: 30 }),
      status({ id: "inactive", category: "adoption_case", isActive: false, sortOrder: 1 }),
      status({ id: "approved", category: "match", sortOrder: 2 }),
      status({ id: "screening", category: "adoption_case", labelZh: "初審", sortOrder: 10 }),
    ];

    expect(filterStatusesByCategory(statuses, "adoption_case").map((item) => item.id)).toEqual([
      "screening",
      "closed",
    ]);
  });

  test("formats fallback display", () => {
    expect(formatFallback("  value  ")).toBe("value");
    expect(formatFallback(null)).toBe("-");
  });

  test("builds finalization payload with cents and nullable optional fields", () => {
    expect(
      buildFinalizationPayload({
        matchId: " match-1 ",
        outcomeStatusId: " outcome-1 ",
        caseNumber: " HK-2026-001 ",
        adoptionFeeHkd: " 888.5 ",
        approvalDate: "2026-06-15",
        pickupDate: " ",
      }),
    ).toEqual({
      matchId: "match-1",
      outcomeStatusId: "outcome-1",
      caseNumber: "HK-2026-001",
      adoptionFeeCents: 88850,
      approvalDate: "2026-06-15",
      pickupDate: null,
    });
  });

  test("returns null finalization payload for invalid money or missing required fields", () => {
    expect(
      buildFinalizationPayload({
        matchId: "match-1",
        outcomeStatusId: "outcome-1",
        caseNumber: "HK-2026-001",
        adoptionFeeHkd: "12.345",
        approvalDate: "2026-06-15",
        pickupDate: "",
      }),
    ).toBeNull();

    expect(
      buildFinalizationPayload({
        matchId: "",
        outcomeStatusId: "outcome-1",
        caseNumber: "HK-2026-001",
        adoptionFeeHkd: "",
        approvalDate: "2026-06-15",
        pickupDate: "",
      }),
    ).toBeNull();
  });

  test("finds approved matches and the active adopted final outcome status", () => {
    const approved = match({
      id: "approved-match",
      isApproved: true,
      status: status({ category: "match", key: "approved", isFinal: true }),
    });
    const rejected = match({
      id: "rejected-match",
      status: status({ category: "match", key: "no" }),
    });
    const adopted = status({
      id: "adopted",
      category: "final_outcome",
      key: "adopted",
      isFinal: true,
      sortOrder: 2,
    });

    expect(findApprovedMatches([rejected, approved])).toEqual([approved]);
    expect(
      findDefaultAdoptedOutcomeStatus([
        status({ id: "other", category: "final_outcome", key: "not_adopted", isFinal: true }),
        adopted,
      ]),
    ).toEqual(adopted);
  });

  test("excludes approved matches that are not active final approved statuses", () => {
    const eligible = match({
      id: "eligible-match",
      isApproved: true,
      status: status({ category: "match", key: "approved", isActive: true, isFinal: true }),
    });
    const inactive = match({
      id: "inactive-match",
      isApproved: true,
      status: status({ category: "match", key: "approved", isActive: false, isFinal: true }),
    });
    const nonFinal = match({
      id: "non-final-match",
      isApproved: true,
      status: status({ category: "match", key: "approved", isActive: true, isFinal: false }),
    });
    const wrongKey = match({
      id: "wrong-key-match",
      isApproved: true,
      status: status({ category: "match", key: "proposed", isActive: true, isFinal: true }),
    });

    expect(findApprovedMatches([inactive, nonFinal, wrongKey, eligible])).toEqual([eligible]);
  });

  test("does not default to an inactive or non-final adopted outcome status", () => {
    expect(
      findDefaultAdoptedOutcomeStatus([
        status({
          id: "inactive-adopted",
          category: "final_outcome",
          key: "adopted",
          isActive: false,
          isFinal: true,
        }),
        status({
          id: "non-final-adopted",
          category: "final_outcome",
          key: "adopted",
          isActive: true,
          isFinal: false,
        }),
      ]),
    ).toBeNull();
  });
});
