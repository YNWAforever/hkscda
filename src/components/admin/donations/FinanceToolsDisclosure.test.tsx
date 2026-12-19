import { expect, test } from "bun:test";

import { renderAdminInChinese } from "../i18n/testing";
import { FinanceToolsDisclosure } from "./FinanceToolsDisclosure";

test("finance tools are not mounted until they are opened", () => {
  const markup = renderAdminInChinese(
    <FinanceToolsDisclosure>
      <div data-finance-tools-child>Delivery jobs</div>
    </FinanceToolsDisclosure>,
  );
  expect(markup).toContain("<details");
  expect(markup).not.toContain("data-finance-tools-child");
});

test("finance tools can open immediately for the dedicated Tools view", () => {
  const markup = renderAdminInChinese(
    <FinanceToolsDisclosure defaultOpen>
      <div data-finance-tools-child>Delivery jobs</div>
    </FinanceToolsDisclosure>,
  );
  expect(markup).toMatch(/<details[^>]*open/);
  expect(markup).toContain("data-finance-tools-child");
});
