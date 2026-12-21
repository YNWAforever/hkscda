import { expect, test } from "bun:test";

import { expectNoChineseInCopy, renderAdminInChinese, renderAdminInEnglish } from "./i18n/testing";
import { FocusCompletion } from "./FocusCompletion";
import { focusCompletionCopy } from "./focusCompletionCopy";

test("English completion copy has no Chinese text", () => {
  expectNoChineseInCopy(focusCompletionCopy.en);
});

test("completion bar explains the change and offers all three next steps", () => {
  const markup = renderAdminInEnglish(
    <FocusCompletion
      message="Content archived."
      detail="The item was removed from this queue."
      nextHref="/admin/content?quality=expired&backlog=content&page=2"
      backHref="/admin/content?quality=expired&page=2"
      viewHref="/admin/content/content-1"
    />,
  );
  expect(markup).toContain('aria-label="Completion result"');
  expect(markup).toContain('tabindex="-1"');
  expect(markup).toContain('role="status"');
  expect(markup).toContain("Content archived.");
  expect(markup).toContain("The item was removed from this queue.");
  expect(markup).toContain("Next item in this queue");
  expect(markup).toContain("Back to filtered queue");
  expect(markup).toContain("View record");
  expect(markup).toContain('href="/admin/content?quality=expired&amp;page=2"');
});

test("completion bar uses Traditional Chinese labels", () => {
  const markup = renderAdminInChinese(
    <FocusCompletion message="已封存。" onNext={() => undefined} backHref="/admin/content" />,
  );
  expect(markup).toContain("完成結果");
  expect(markup).toContain("隊列中的下一項");
  expect(markup).toContain("返回篩選清單");
});

test("record completions can use list wording and router-safe back actions", () => {
  const markup = renderAdminInEnglish(
    <FocusCompletion
      message="Draft saved."
      onNext={() => undefined}
      nextLabel="Next item in this list"
      onBack={() => undefined}
      backLabel="Back to filtered list"
    />,
  );
  expect(markup).toContain("Next item in this list");
  expect(markup).toContain("Back to filtered list");
  expect(markup).toContain("<button");
  expect(markup).not.toContain("<a");
});

test("completion can omit its live status when another status announces the result", () => {
  const markup = renderAdminInEnglish(
    <FocusCompletion message="Version published." announce={false} onBack={() => undefined} />,
  );
  expect(markup).toContain("Version published.");
  expect(markup).not.toContain('role="status"');
});
