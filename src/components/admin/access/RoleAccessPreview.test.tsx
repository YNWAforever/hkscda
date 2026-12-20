import { describe, expect, test } from "bun:test";

import { expectNoChineseText, renderAdminInChinese, renderAdminInEnglish } from "../i18n/testing";
import {
  RoleAccessChangePreview,
  RoleAccessComparison,
  RoleAccessPreview,
} from "./RoleAccessPreview";

describe("role access preview components", () => {
  test("renders derived page groups in both languages without leaking English-only copy", () => {
    const english = renderAdminInEnglish(<RoleAccessPreview role="staff" />);
    expectNoChineseText(english);
    expect(english).toContain("Adoption management");
    expect(english).toContain("Applications");
    expect(english).toContain("Cannot open supporter records");
    expect(english).not.toContain("Access management");

    const chinese = renderAdminInChinese(<RoleAccessPreview role="treasurer" />);
    expect(chinese).toContain("捐款與助養");
    expect(chinese).toContain("支持者");
    expect(chinese).toContain("所有角色也可使用待辦總覽。");
  });

  test("compares all three roles from the canonical navigation", () => {
    const english = renderAdminInEnglish(<RoleAccessComparison />);
    expectNoChineseText(english);
    expect(english).toContain("Role access comparison");
    expect(english).toContain("Compare pages for all three roles");
    expect(english).toContain('data-role-preview="admin"');
    expect(english).toContain("Access management");
    expect(english).toContain('data-role-preview="treasurer"');
    expect(english).toContain('data-role-preview="staff"');

    const chinese = renderAdminInChinese(<RoleAccessComparison />);
    expect(chinese).toContain("角色權限對照");
    expect(chinese).toContain("比較三個角色的頁面範圍");
  });

  test("states gained and lost pages for a role change", () => {
    const english = renderAdminInEnglish(
      <RoleAccessChangePreview fromRole="staff" toRole="treasurer" />,
    );
    expectNoChineseText(english);
    expect(english).toContain("Page access changes");
    expect(english).toContain("Can now open:");
    expect(english).toContain("Supporters");
    expect(english).toContain("Can no longer open:");
    expect(english).toContain("Applications");

    const same = renderAdminInEnglish(<RoleAccessChangePreview fromRole="admin" toRole="admin" />);
    expect(same).toContain("The page range does not change.");
  });
});
