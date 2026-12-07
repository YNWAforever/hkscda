import { describe, expect, test } from "bun:test";

import type { AdoptionImpactWindow } from "../../../lib/adoptionImpact/types";
import { expectNoChineseText, renderAdminInChinese, renderAdminInEnglish } from "../i18n/testing";
import { AdoptionImpactManagementView } from "./AdoptionImpactManagement";

const data: AdoptionImpactWindow = {
  months: [
    { month: "2026-01", systemCount: 3, manual: null },
    {
      month: "2026-02",
      systemCount: 0,
      manual: { count: 7, version: 2, updatedAt: "2026-02-08T00:00:00.000Z" },
    },
  ],
};

const handlers = {
  onSave: () => undefined,
  onClear: async () => undefined,
  onReload: () => undefined,
};

describe("AdoptionImpactManagementView", () => {
  test("shows the system baseline beside an editable association figure", () => {
    const markup = renderAdminInChinese(<AdoptionImpactManagementView data={data} {...handlers} />);
    expect(markup).toContain("歷年領養數字");
    expect(markup).toContain("留空時，公開頁會顯示本站系統記錄");
    expect(markup).toContain("2026年1月");
    expect(markup).toContain("2026年2月");
    expect(markup).toContain("系統記錄 3 宗");
    expect(markup).toContain('value="7"');
    expect(markup).toContain("清除");
    expect(markup).toContain("＊");
  });

  test("renders the English screen without Chinese copy", () => {
    const markup = renderAdminInEnglish(<AdoptionImpactManagementView data={data} {...handlers} />);
    expect(markup).toContain("Historical adoption figures");
    expect(markup).toContain("Jan 2026");
    expect(markup).toContain("System record: 3");
    expectNoChineseText(markup, { allow: ["2026年1月", "2026年2月"] });
  });

  test("announces loading and a load failure", () => {
    const loading = renderAdminInChinese(<AdoptionImpactManagementView loading {...handlers} />);
    expect(loading).toContain("載入領養數字中");

    const failed = renderAdminInChinese(
      <AdoptionImpactManagementView
        {...handlers}
        loadFailure={{ error: new Error("boom"), onRetry: () => undefined }}
      />,
    );
    expect(failed).toContain('role="alert"');
  });
});
