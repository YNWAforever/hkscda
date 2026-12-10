import { expect, test } from "bun:test";

import { BANK_STATEMENT_HEADER } from "../../../lib/donations/bankStatementDryRun";
import { bankPanelCopy } from "./bankCopy";
import { BANK_STATEMENT_COLUMNS } from "./bankColumns";

test("the explained columns are the parser's header, in order", () => {
  expect(BANK_STATEMENT_COLUMNS.join(",")).toBe(BANK_STATEMENT_HEADER);
});

test("every column has a description in both languages", () => {
  for (const half of [bankPanelCopy.zh, bankPanelCopy.en]) {
    expect(Object.keys(half.columnDescriptions).sort()).toEqual([...BANK_STATEMENT_COLUMNS].sort());
  }
});
