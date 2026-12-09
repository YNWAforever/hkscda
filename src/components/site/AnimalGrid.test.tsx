import { describe, expect, mock, test } from "bun:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("@tanstack/react-router", () => ({
  Link: ({ children, to, ...props }: { children: ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => () => undefined,
}));

describe("AnimalGrid", () => {
  test("announces filters, totals, and a useful empty state", async () => {
    const { AnimalGrid } = await import("./AnimalGrid");
    const markup = renderToStaticMarkup(
      <AnimalGrid
        animals={[]}
        total={0}
        page={1}
        ageFilter="all"
        genderFilter="all"
        animalLabel="貓"
      />,
    );

    expect(markup).toContain("全部年齡");
    expect(markup).toContain("全部性別");
    expect(markup).toContain("共 0 隻貓");
    expect(markup).toContain("暫時沒有符合條件的貓");
    expect(markup).toContain("public-filter-shell");
    expect(markup).toContain("public-state-shell");
    expect(markup).toContain("min-h-11");
  });
});

test("describes empty sponsorship searches in terms of sponsorship", async () => {
  const { AnimalGrid } = await import("./AnimalGrid");
  const markup = renderToStaticMarkup(
    <AnimalGrid
      intent="sponsorship"
      animals={[]}
      total={0}
      page={1}
      ageFilter="bb"
      animalLabel="助養動物"
    />,
  );
  expect(markup).toContain("查看其他待助養動物");
  expect(markup).toContain("清除篩選");
  expect(markup).not.toContain("申請領養");
});

test("exposes labelled profile controls, active filters and empty recovery", async () => {
  const { AnimalGrid } = await import("./AnimalGrid");
  const markup = renderToStaticMarkup(
    <AnimalGrid
      animals={[]}
      total={0}
      page={1}
      ageFilter="all"
      genderFilter="all"
      q="C017"
      neutered="unknown"
      suitability="experienced"
    />,
  );
  for (const value of [
    'maxLength="80"',
    'value="C017"',
    "名字或編號",
    "絕育記錄",
    "領養經驗",
    "移除篩選：搜尋：C017",
    "清除全部",
    "清除篩選",
  ])
    expect(markup).toContain(value);
});

test("offers a remembered standard or compact card view on phones", async () => {
  const { AnimalGrid } = await import("./AnimalGrid");
  const markup = renderToStaticMarkup(
    <AnimalGrid animals={[]} total={0} page={1} ageFilter="all" genderFilter="all" />,
  );
  expect(markup).toContain('role="group"');
  expect(markup).toContain("動物卡片顯示方式");
  expect(markup).toMatch(/aria-pressed="false"[^>]*>標準<\/button>/);
  expect(markup).toMatch(/aria-pressed="true"[^>]*>精簡<\/button>/);
});

test("detailed filters open for a filtered URL and start collapsed otherwise", async () => {
  const { AnimalGrid } = await import("./AnimalGrid");
  for (const suitability of ["all", "newbie"] as const) {
    const html = renderToStaticMarkup(
      <AnimalGrid animals={[]} total={0} page={1} ageFilter="all" q="" suitability={suitability} />,
    );
    expect(/<details[^>]* open=""/.test(html)).toBe(suitability === "newbie");
    expect(html).toContain("更多篩選（絕育、領養經驗）");
    expect(html.indexOf('type="search"')).toBeLessThan(html.indexOf("<details"));
  }
});
