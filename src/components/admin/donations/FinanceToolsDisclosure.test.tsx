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
