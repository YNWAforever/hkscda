import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

test("supporter recovery offers a generic email verification path", async () => {
  const { SupporterPage } = await import("./supporter");
  const markup = renderToStaticMarkup(<SupporterPage />);
  expect(markup).toContain("找回");
  expect(markup).toContain("電郵");
  expect(markup).toContain("人機驗證");
});

test("English receipt links have an English supporter verification form and language switch", async () => {
  const { SupporterPage } = await import("./supporter");
  const markup = renderToStaticMarkup(<SupporterPage language="en" onLanguageChange={() => {}} />);
  expect(markup).toContain('<main lang="en"');
  expect(markup).toContain("Recover your supporter records");
  expect(markup).toContain("Email address");
  expect(markup).toContain("Send sign-in email");
  expect(markup).toContain("This page does not confirm whether an account exists.");
  expect(markup).toContain('aria-pressed="true"');
});
