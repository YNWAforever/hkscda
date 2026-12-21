import { expect, test } from "bun:test";

import { ADMIN_NAV_ITEMS } from "./adminNav";
import { SETTINGS_DESTINATIONS } from "./setup/settingsCatalog";
import {
  ADOPTION_WORKSPACE_ORDER,
  DONATION_WORKSPACE_ORDER,
  getContentWorkspaceTab,
} from "./workspaceNav";

test("every Website content destination has a canonical workspace tab", () => {
  const expected: Record<string, "pages" | "site"> = {
    content: "pages",
    "partner-logos": "site",
    "adoption-information": "site",
    knowledge: "site",
    governance: "site",
    faq: "site",
    "about-pages": "site",
  };
  for (const item of ADMIN_NAV_ITEMS.filter((candidate) => candidate.group === "promotion")) {
    expect(getContentWorkspaceTab(item.to.split("?")[0]!), item.id).toBe(expected[item.id]);
  }
});

test("adoption and donation workspace tabs cover every destination in their group", () => {
  const adoptionIds = ADMIN_NAV_ITEMS.filter((item) => item.group === "adoptions").map(
    (item) => item.id,
  );
  const donationIds = ADMIN_NAV_ITEMS.filter((item) => item.group === "donations").map(
    (item) => item.id,
  );
  expect(adoptionIds.sort()).toEqual([...ADOPTION_WORKSPACE_ORDER].sort());
  expect(donationIds.sort()).toEqual([...DONATION_WORKSPACE_ORDER].sort());
});

test("every administration destination has a Setup home", () => {
  const setupPaths = new Set(SETTINGS_DESTINATIONS.map((destination) => destination.to));
  for (const item of ADMIN_NAV_ITEMS.filter(
    (candidate) => candidate.group === "system" && candidate.id !== "setup",
  )) {
    expect(setupPaths.has(item.to), item.id).toBe(true);
  }
});
