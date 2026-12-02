import { describe, expect, mock, test } from "bun:test";
import { renderAdminInChinese } from "../i18n/testing";

const realReactQuery = await import("@tanstack/react-query");

let entriesError: Error | null = null;
let searchGapsError: Error | null = null;

// The page runs two independent queries; tell them apart by key.
mock.module("@tanstack/react-query", () => ({
  ...realReactQuery,
  useQueryClient: () => ({ invalidateQueries: async () => {} }),
  useMutation: () => ({ mutate: () => {}, isPending: false, isError: false }),
  useQuery: ({ queryKey }: { queryKey: readonly unknown[] }) => {
    const isSearchGaps = queryKey[0] === "admin-faq-search-gaps";
    const error = isSearchGaps ? searchGapsError : entriesError;
    return {
      data: error ? undefined : isSearchGaps ? { days: 30, gaps: [] } : [],
      error,
      isLoading: false,
      isError: error !== null,
      isFetching: false,
      refetch: () => {},
    };
  },
}));

const { FaqManagement, FaqEntryForm } = await import("./FaqManagement");

const draft = {
  category: "donation" as const,
  questionZh: "如何捐款？",
  questionEn: "How do I donate?",
  answerZh: "請使用捐款表格。",
  answerEn: "Please use the donation form.",
  keywordsZh: "捐款",
  keywordsEn: "donate",
  ctaKey: "",
  sensitive: false,
  sortOrder: 0,
  isActive: true,
};

function renderForm(overrides: Partial<typeof draft> = {}) {
  return renderAdminInChinese(
    <FaqEntryForm
      draft={{ ...draft, ...overrides }}
      onDraftChange={() => {}}
      onSubmit={() => {}}
      onCancel={() => {}}
      pending={false}
      failed={false}
    />,
  );
}

describe("FaqManagement", () => {
  test("shows a retry control instead of the old unclickable reload message on failure", () => {
    entriesError = new Error("boom");
    const markup = renderAdminInChinese(<FaqManagement />);
    expect(markup).toContain("無法載入常見問題");
    expect(markup).toContain("重試");
    expect(markup).not.toContain("未能載入");
    expect(markup).not.toContain("測試答案");
    entriesError = null;
  });

  test("shows the answer tester under the header and above the table", () => {
    const markup = renderAdminInChinese(<FaqManagement />);

    const heading = markup.indexOf("常見問題</h1>");
    const tester = markup.indexOf("測試答案");
    const table = markup.indexOf("<table");
    expect(heading).toBeGreaterThanOrEqual(0);
    expect(tester).toBeGreaterThan(heading);
    expect(table).toBeGreaterThan(tester);
  });

  test("shows the search-gap report under the header and above the answer tester", () => {
    const markup = renderAdminInChinese(<FaqManagement />);

    const heading = markup.indexOf("常見問題</h1>");
    const report = markup.indexOf("搜尋未有答案的主題（過去 30 日）");
    const tester = markup.indexOf("測試答案");
    expect(report).toBeGreaterThan(heading);
    expect(tester).toBeGreaterThan(report);
  });

  test("shows the search-gap report even when the FAQ list failed to load", () => {
    entriesError = new Error("boom");
    const markup = renderAdminInChinese(<FaqManagement />);
    entriesError = null;

    expect(markup).toContain("無法載入常見問題");
    expect(markup).toContain("搜尋未有答案的主題（過去 30 日）");
    expect(markup).toContain("過去 30 日未有訪客搜尋找不到答案。");
  });

  test("a failed search-gap report does not hide the FAQ list", () => {
    searchGapsError = new Error("boom");
    const markup = renderAdminInChinese(<FaqManagement />);
    searchGapsError = null;

    expect(markup).toContain("無法載入搜尋主題報告");
    expect(markup).toContain("測試答案");
    expect(markup).toContain("<table");
    expect(markup).not.toContain("無法載入常見問題");
  });
});

describe("FaqEntryForm text limits", () => {
  test("names the field, limit and current length beside an over-long Chinese answer", () => {
    const markup = renderForm({ answerZh: "字".repeat(4001) });

    expect(markup).toContain("答案（中文）最多 4,000 字（目前 4,001 字）");
    expect(markup).toContain('aria-invalid="true"');
    expect(markup).toContain('aria-describedby="faq-answerZh-hint faq-answerZh-error"');
    expect(markup).toContain('id="faq-answerZh-error"');
    // The form stays editable with every typed field still shown.
    expect(markup).toContain("字".repeat(10));
    expect(markup).toContain(">儲存</button>");
  });

  test("shows each limit before a save is attempted", () => {
    const markup = renderForm();

    expect(markup).toContain('id="faq-questionZh-hint"');
    expect(markup).toContain("上限 300 字");
    expect(markup).toContain('id="faq-answerZh-hint"');
    expect(markup).toContain("上限 4,000 字");
    expect(markup).toContain('aria-describedby="faq-answerZh-hint"');
  });

  test("shows no limit error while every field is within the API limits", () => {
    const markup = renderForm({ answerZh: "字".repeat(4000) });

    expect(markup).not.toContain("最多 4,000 字");
    expect(markup).not.toContain('aria-invalid="true"');
    expect(markup).not.toContain('id="faq-answerZh-error"');
  });

  test("names an over-long question with its own 300-character limit", () => {
    const markup = renderForm({ questionEn: "q".repeat(301) });

    expect(markup).toContain("Question (English)最多 300 字（目前 301 字）");
  });
});
