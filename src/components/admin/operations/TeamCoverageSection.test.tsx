import { expect, mock, test } from "bun:test";

const realQuery = await import("@tanstack/react-query");

type QueryState = {
  data?: { coverage?: unknown };
  isLoading?: boolean;
  isError?: boolean;
  isFetching?: boolean;
  refetch?: () => void;
};

let coverageQuery: QueryState = {};

mock.module("@tanstack/react-query", () => ({
  ...realQuery,
  useQuery: () => coverageQuery,
  useQueryClient: () => ({ invalidateQueries: async () => {} }),
}));

const { TeamCoverageSection } = await import("./TeamCoverage");
const { renderAdminInChinese, renderAdminInEnglish } = await import("../i18n/testing");

const admin = {
  authUserId: "a1",
  role: "admin" as const,
  status: "active" as const,
};

test("unavailable coverage renders a retryable partial state in both languages", () => {
  coverageQuery = { isError: true, isLoading: false, isFetching: false, refetch: () => {} };
  const zh = renderAdminInChinese(<TeamCoverageSection admin={admin} />);
  expect(zh).toContain("團隊覆蓋");
  expect(zh).toContain("未能讀取團隊覆蓋");
  expect(zh).toContain("重新載入");
  expect(zh).toContain('role="alert"');

  const en = renderAdminInEnglish(<TeamCoverageSection admin={admin} />);
  expect(en).toContain("Team coverage");
  expect(en).toContain("Team coverage could not be read");
  expect(en).toContain("Try again");
});

test("a role with no permitted coverage domain sees no empty card", () => {
  coverageQuery = {
    data: { coverage: { generatedAt: "2026-12-21T00:00:00Z", domains: [] } },
    isLoading: false,
    isError: false,
  };
  expect(renderAdminInChinese(<TeamCoverageSection admin={admin} />)).toBe("");
  expect(renderAdminInEnglish(<TeamCoverageSection admin={admin} />)).toBe("");
});

test("an older cached response shape does not crash or invent coverage", () => {
  coverageQuery = { data: { coverage: undefined }, isLoading: false, isError: false };
  expect(renderAdminInChinese(<TeamCoverageSection admin={admin} />)).toBe("");
});

test("loading coverage does not show zero counts", () => {
  coverageQuery = { isLoading: true, isError: false, isFetching: true };
  const zh = renderAdminInChinese(<TeamCoverageSection admin={admin} />);
  expect(zh).toContain("正在載入團隊覆蓋");
  expect(zh).not.toContain("未分派：0");
});
