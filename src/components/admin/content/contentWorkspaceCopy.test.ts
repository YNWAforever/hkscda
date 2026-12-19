import { expect, test } from "bun:test";

import { expectNoChineseInCopy } from "../i18n/testing";
import { contentWorkspaceCopy } from "./contentWorkspaceCopy";

test("content workspace copy has an English label and description for every item", () => {
  expectNoChineseInCopy(contentWorkspaceCopy.en);
  const enItems = contentWorkspaceCopy.en.hub.items;
  const zhItems = contentWorkspaceCopy.zh.hub.items;
  expect(Object.keys(zhItems).sort()).toEqual(Object.keys(enItems).sort());
  for (const key of Object.keys(enItems) as (keyof typeof enItems)[]) {
    const item = enItems[key];
    expect(item.label.length).toBeGreaterThan(2);
    expect(item.description.endsWith(".")).toBe(true);
    expect(zhItems[key].label.length).toBeGreaterThan(1);
    expect(zhItems[key].description.length).toBeGreaterThan(3);
  }
  expect(contentWorkspaceCopy.zh.tabs.pages).toBe("頁面");
});
