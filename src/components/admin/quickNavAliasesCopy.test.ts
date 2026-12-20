import { describe, expect, test } from "bun:test";

import { expectNoChineseInCopy } from "./i18n/testing";
import { quickNavAliasesCopy } from "./quickNavAliasesCopy";

describe("QuickNav plain-language aliases", () => {
  test("includes the bilingual phrases that map to common admin work", () => {
    expect(quickNavAliasesCopy.zh.tasks.content_expired).toContain("過期內容");
    expect(quickNavAliasesCopy.zh.tasks.adoption_unassigned).toContain("未分派個案");
    expect(quickNavAliasesCopy.zh.tasks.payment_pending).toContain("對帳");
    expect(quickNavAliasesCopy.zh.tasks.volunteer_pending).toContain("義工名單");
    expect(quickNavAliasesCopy.zh.settings["payment-methods"]).toContain("付款方式");
    expect(quickNavAliasesCopy.zh.shortcuts["add-animal"]).toContain("新增動物");

    expect(quickNavAliasesCopy.en.tasks.content_expired).toContain("expired content");
    expect(quickNavAliasesCopy.en.tasks.adoption_unassigned).toContain("unassigned cases");
    expect(quickNavAliasesCopy.en.tasks.payment_pending).toContain("reconciliation");
    expect(quickNavAliasesCopy.en.tasks.volunteer_pending).toContain("volunteer list");
    expect(quickNavAliasesCopy.en.settings["payment-methods"]).toContain("payment methods");
    expect(quickNavAliasesCopy.en.shortcuts["add-animal"]).toContain("add animal");
  });

  test("the English aliases contain no Chinese", () => {
    expectNoChineseInCopy(quickNavAliasesCopy.en);
  });
});
