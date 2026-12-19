import { expect, test } from "bun:test";

import { expectNoChineseInCopy } from "../i18n/testing";
import { paymentsWorkspaceCopy } from "./paymentsWorkspaceCopy";

test("payments workspace copy stays English in the English language", () => {
  expectNoChineseInCopy(paymentsWorkspaceCopy.en);
  expect(paymentsWorkspaceCopy.en.tabs).toEqual({
    exceptions: "Exceptions",
    records: "Records",
    tools: "Tools",
  });
});
