import { describe, expect, test } from "bun:test";
import { toInput } from "./GovernanceManagement";
import { boardMemberDraftChanged, draftFromMember } from "./governanceDraft";

const MEMBER = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "陳大文",
  roleTitle: "主席",
  sortOrder: 0,
  effectiveDate: "2026-08-01",
  isActive: true,
  revision: 3,
  createdAt: "2026-08-01T00:00:00Z",
  updatedAt: "2026-08-01T00:00:00Z",
};

describe("toInput", () => {
  test("omits id for a new-member draft", () => {
    expect(
      toInput({ name: "陳大文", roleTitle: "主席", sortOrder: 0, effectiveDate: "2026-08-01" }),
    ).toEqual({ name: "陳大文", roleTitle: "主席", sortOrder: 0, effectiveDate: "2026-08-01" });
  });

  test("includes id when editing an existing member", () => {
    expect(
      toInput({
        id: "11111111-1111-4111-8111-111111111111",
        name: "陳大文",
        roleTitle: "主席",
        sortOrder: 0,
        effectiveDate: "2026-08-01",
      }),
    ).toEqual({
      id: "11111111-1111-4111-8111-111111111111",
      name: "陳大文",
      roleTitle: "主席",
      sortOrder: 0,
      effectiveDate: "2026-08-01",
    });
  });
});

describe("boardMemberDraftChanged", () => {
  test("the loaded member is clean, and any edited field is dirty", () => {
    const baseline = draftFromMember(MEMBER, () => new Date("2026-07-01T00:00:00Z"));
    expect(boardMemberDraftChanged(baseline, baseline)).toBe(false);
    expect(boardMemberDraftChanged({ ...baseline, name: "陳大文 " }, baseline)).toBe(true);
    expect(boardMemberDraftChanged({ ...baseline, roleTitle: "副主席" }, baseline)).toBe(true);
    expect(boardMemberDraftChanged({ ...baseline, sortOrder: 2 }, baseline)).toBe(true);
    expect(boardMemberDraftChanged({ ...baseline, effectiveDate: "2026-09-01" }, baseline)).toBe(
      true,
    );
  });

  test("typing a value back to the saved one is clean again", () => {
    const baseline = draftFromMember(MEMBER);
    const edited = { ...baseline, name: "測試" };
    expect(boardMemberDraftChanged(edited, baseline)).toBe(true);
    expect(boardMemberDraftChanged({ ...edited, name: MEMBER.name }, baseline)).toBe(false);
  });

  test("a new member's untouched defaults are clean and a typed name is dirty", () => {
    const baseline = draftFromMember(undefined, () => new Date("2026-07-01T00:00:00Z"));
    expect(boardMemberDraftChanged({ ...baseline }, baseline)).toBe(false);
    expect(boardMemberDraftChanged({ ...baseline, name: "新成員" }, baseline)).toBe(true);
    expect(boardMemberDraftChanged({ ...baseline, effectiveDate: "2026-08-01" }, baseline)).toBe(
      true,
    );
  });
});
