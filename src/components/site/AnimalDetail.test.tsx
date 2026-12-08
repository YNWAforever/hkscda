import { describe, expect, mock, test } from "bun:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ShortlistProvider } from "./ShortlistProvider";
import { SponsorshipSelectionContext } from "./sponsorship/selectionContext";
import { jointAdoptionAnimalIds } from "../../lib/publicAdoption/jointAdoption";

mock.module("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    search,
    params,
    ...props
  }: {
    children: ReactNode;
    to: string;
    search?: Record<string, string>;
    params?: { id: string };
  }) => (
    <a
      href={
        (params ? to.replace("$id", params.id) : to) +
        (search ? `?${new URLSearchParams(search)}` : "")
      }
      {...props}
    >
      {children}
    </a>
  ),
}));

const animal = {
  id: "animal-1",
  type: "cat" as const,
  name: "小白",
  name_en: "Snowy",
  gender: "female" as const,
  age: "2歲",
  age_en: null,
  description: "親人，喜歡曬太陽",
  description_en: null,
  notes: "需要安靜家庭",
  notes_en: null,
  status: "available" as const,
  image_url: null,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-03-15T00:00:00.000Z",
};

describe("AnimalDetail", () => {
  test("links the opposite public profile only when it was resolved", async () => {
    const { AnimalDetail } = await import("./AnimalDetail");
    const render = (intent: "adoption" | "sponsorship", oppositeProfile?: "cat" | "sponsor") =>
      renderToStaticMarkup(
        <ShortlistProvider>
          <AnimalDetail
            animal={{ ...animal, oppositeProfile }}
            intent={intent}
            backHref={intent === "adoption" ? "/animals/cat" : "/sponsors"}
            backLabel="返回"
          />
        </ShortlistProvider>,
      );
    expect(render("adoption", "sponsor")).toContain('href="/sponsors/animal-1"');
    expect(render("sponsorship", "cat")).toContain('href="/animals/cat/animal-1"');
    expect(render("adoption")).not.toContain('href="/sponsors/animal-1"');
  });

  test("exposes the partner only when publicly available", async () => {
    const { AnimalDetail } = await import("./AnimalDetail");
    const [moon, star] = jointAdoptionAnimalIds;
    const render = (jointAdoptionPartner: { id: string; name: string } | null) =>
      renderToStaticMarkup(
        <ShortlistProvider>
          <AnimalDetail
            animal={{ ...animal, id: moon, jointAdoptionPartner }}
            backHref="/animals/cat"
            backLabel="返回"
          />
        </ShortlistProvider>,
      );
    const available = render({ id: star, name: "追星" });
    expect(available).toContain(`href="/animals/cat/${star}"`);
    expect(available).toContain("追星");
    const unavailable = render(null);
    expect(unavailable).toContain("這對貓貓目前未能一起申請領養");
    expect(unavailable).not.toContain(star);
    expect(unavailable).not.toContain("追星");
    expect(unavailable).not.toContain("加入領養清單");
  });
  test("applies the main photo crop position on the detail page", async () => {
    const { AnimalDetail } = await import("./AnimalDetail");
    const markup = renderToStaticMarkup(
      <ShortlistProvider>
        <AnimalDetail
          animal={{
            ...animal,
            image_url: "https://example.test/cat.jpg",
            image_focal_x: 30,
            image_focal_y: 60,
          }}
          backHref="/animals/cat"
          backLabel="返回"
        />
      </ShortlistProvider>,
    );
    expect(markup).toContain("object-position:30% 60%");
    expect(markup).toContain("animal-profile-photo-detail");
  });

  test("returns to the visitor's listing page and filters", async () => {
    const { AnimalDetail } = await import("./AnimalDetail");
    const markup = renderToStaticMarkup(
      <ShortlistProvider>
        <AnimalDetail
          animal={animal}
          backHref="/animals/cat"
          backLabel="返回貓貓列表"
          backSearch={{ page: 2, filter: "adult", gender: "female", q: "Pocky" }}
        />
      </ShortlistProvider>,
    );
    expect(markup).toContain(
      'href="/animals/cat?page=2&amp;filter=adult&amp;gender=female&amp;q=Pocky"',
    );
  });

  test("renders the breadcrumb, fact list, and shortlist action inside the detail panel", async () => {
    const { AnimalDetail } = await import("./AnimalDetail");
    const markup = renderToStaticMarkup(
      <ShortlistProvider>
        <AnimalDetail animal={animal} backHref="/animals/cat" backLabel="返回貓貓列表" />
      </ShortlistProvider>,
    );

    expect(markup).toContain("detail-page");
    expect(markup).toContain('href="/animals/cat"');
    expect(markup).toContain("返回貓貓列表");
    expect(markup).toContain("小白");
    expect(markup).toContain("Snowy");
    expect(markup).toContain("fact-list");
    expect(markup).toContain("母");
    expect(markup).toContain("2歲");
    expect(markup).toContain("成年");
    expect(markup).toContain("加入領養清單");
    expect(markup).toContain("親人，喜歡曬太陽");
    expect(markup).not.toContain("需要安靜家庭");
    expect(markup).not.toContain("絕育</dt>");
    expect(markup).not.toContain("未有記錄");
  });

  test("shows the icon fallback instead of an <img> when the animal has no photo", async () => {
    const { AnimalDetail } = await import("./AnimalDetail");
    const markup = renderToStaticMarkup(
      <ShortlistProvider>
        <AnimalDetail animal={animal} backHref="/animals/cat" backLabel="返回貓貓列表" />
      </ShortlistProvider>,
    );

    expect(markup).toContain("detail-image-fallback");
    expect(markup).not.toContain("<img");
  });
});

test("shows reviewed profile sections and dated care facts without exposing notes", async () => {
  const { AnimalDetail } = await import("./AnimalDetail");
  const profile = {
    code: "C017",
    birthday: "2020-01-01",
    neutered: true,
    suitability: "newbie" as const,
    personality: "安靜",
    health: "需定期覆診",
    story: "已完成評估 <script>unsafe</script>",
    recordDate: "2026-01-01",
  };
  const markup = renderToStaticMarkup(
    <ShortlistProvider>
      <SponsorshipSelectionContext.Provider value={{ state: "available", retry: () => {} }}>
        <AnimalDetail
          animal={{ ...animal, public_profile: profile }}
          intent="sponsorship"
          backHref="/sponsors"
          backLabel="返回助養列表"
        />
      </SponsorshipSelectionContext.Provider>
    </ShortlistProvider>,
  );
  for (const value of [
    "C017",
    "已絕育",
    "適合新手",
    "安靜",
    "需定期覆診",
    "原始記錄日期",
    "2026-01-01",
    "加入助養清單",
  ])
    expect(markup).toContain(value);
  expect(markup).not.toContain(animal.notes);
  expect(markup).not.toContain("<script>");
  expect(markup.match(/<h1(?:\s|>)/g)).toHaveLength(1);
});

test("offers a sponsorship enquiry on a direct animal detail when terms are unavailable", async () => {
  const { AnimalDetail } = await import("./AnimalDetail");
  const markup = renderToStaticMarkup(
    <ShortlistProvider>
      <SponsorshipSelectionContext.Provider value={{ state: "unavailable", retry: () => {} }}>
        <AnimalDetail
          animal={animal}
          intent="sponsorship"
          backHref="/sponsors"
          backLabel="返回助養列表"
        />
      </SponsorshipSelectionContext.Provider>
    </ShortlistProvider>,
  );
  expect(markup).toContain('href="mailto:info@hkscda.com"');
  expect(markup).not.toContain("加入助養清單");
});

test("omits an unrecorded age group without inventing an age", async () => {
  const { AnimalDetail } = await import("./AnimalDetail");
  const markup = renderToStaticMarkup(
    <ShortlistProvider>
      <AnimalDetail
        animal={{ ...animal, age: "不詳" }}
        backHref="/animals/cat"
        backLabel="返回列表"
      />
    </ShortlistProvider>,
  );
  expect(markup).not.toContain("年齡組別</dt>");
  expect(markup).not.toContain("成年");
});

test("detail preserves hero and renders only approved ordered gallery metadata", async () => {
  const { AnimalDetail } = await import("./AnimalDetail");
  const markup = renderToStaticMarkup(
    <ShortlistProvider>
      <AnimalDetail
        animal={{
          ...animal,
          image_url: "https://example.invalid/original.jpg",
          gallery: [
            {
              id: "pending",
              url: "https://example.invalid/pending.jpg",
              draft_path: null,
              alt_zh: "待審",
              alt_en: null,
              source: "內部",
              focal_x: 50,
              focal_y: 50,
              review_status: "pending",
              sort_order: 0,
            },
            {
              id: "approved",
              url: "https://example.invalid/gallery.jpg",
              draft_path: null,
              alt_zh: "小白在窗邊",
              alt_en: "Snowy by window",
              source: "HKSCDA staff",
              focal_x: 25,
              focal_y: 75,
              review_status: "approved",
              sort_order: 1,
            },
          ],
        }}
        backHref="/animals/cat"
        backLabel="返回列表"
      />
    </ShortlistProvider>,
  );
  expect(markup).toContain("original.jpg");
  expect(markup).toContain("gallery.jpg");
  expect(markup).toContain('alt="小白在窗邊"');
  expect(markup).toContain("object-position:25% 75%");
  expect(markup).toContain("相片來源：HKSCDA staff");
  expect(markup).not.toContain("pending.jpg");
});
