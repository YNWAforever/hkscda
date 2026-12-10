import { expect, test } from "bun:test";

import { hashOpensFinanceTools } from "./financeToolsHash";

test("a deep link to the failed jobs opens the tools", () => {
  expect(hashOpensFinanceTools("#delivery-jobs")).toBe(true);
  expect(hashOpensFinanceTools("delivery-jobs")).toBe(true);
});

test("no hash, or any other hash, leaves them collapsed", () => {
  expect(hashOpensFinanceTools("")).toBe(false);
  expect(hashOpensFinanceTools("#")).toBe(false);
  expect(hashOpensFinanceTools("#delivery-jobs-x")).toBe(false);
  expect(hashOpensFinanceTools("#main")).toBe(false);
});
