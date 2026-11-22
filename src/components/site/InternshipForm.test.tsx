import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Route } from "../../routes/internships";
import { InternshipForm } from "./InternshipForm";
import { resolveAvailableShelter } from "./resolveInternshipShelter";

test("exposes the internship heading in a single main landmark on the server", () => {
  expect(Route.options.ssr).not.toBe(false);
  expect(Route.options.component).toBe(InternshipForm);
  const markup = renderToStaticMarkup(<InternshipForm />);
  expect(markup.match(/<main\b/g)).toHaveLength(1);
  expect(markup).toMatch(/<main\b[^>]*>[\s\S]*<h1\b[^>]*>獸醫學生實習申請<\/h1>/);
  expect(markup).toContain("正在確認實習收生安排");
  expect(markup).not.toContain("取得登入電郵");
});

describe("internship shelter selection", () => {
  test("submits the only published shelter when the default is unavailable", () => {
    expect(resolveAvailableShelter("cat", ["dog"])).toBe("dog");
  });

  test("keeps a valid user choice and follows later published options", () => {
    expect(resolveAvailableShelter("dog", ["cat", "dog"])).toBe("dog");
    expect(resolveAvailableShelter("dog", ["cat"])).toBe("cat");
    expect(resolveAvailableShelter("dog", [])).toBe("");
  });
});
