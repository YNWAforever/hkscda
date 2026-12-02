import { describe, expect, test } from "bun:test";

import {
  buildContentSearchParams,
  buildContentSummarySearches,
  canSetMediaAsCover,
  contentStatusTone,
  contentSummaryTotals,
  copyTextToClipboard,
  formatContentTypeLabel,
  formatIsoForDatetimeLocal,
  parseDatetimeLocalToIso,
  parseSocialHashtags,
  sameSocialHashtags,
  socialCopyClipboardText,
  socialCopyDraftIsDirty,
  suggestSlug,
} from "./contentAdminLogic";
import type { SocialCopyVariant } from "../../../lib/content/types";
import { CONTENT_SLUG_MAX } from "../../../lib/content/limits";
import { publicStorySlugInputSchema } from "../../../lib/content/schemas";
import { contentCommonCopy } from "./contentCommonCopy";

describe("contentAdminLogic", () => {
  test("builds bounded content search params", () => {
    expect(
      buildContentSearchParams({
        q: "  小白 ",
        type: "rescue_story",
        status: "published",
        rescueRegion: "灣仔",
        page: 2,
      }).toString(),
    ).toBe(
      "q=%E5%B0%8F%E7%99%BD&type=rescue_story&status=published&rescueRegion=%E7%81%A3%E4%BB%94&page=2&pageSize=25",
    );
  });

  test("buildContentSearchParams serializes the new admin filters", () => {
    const params = buildContentSearchParams({
      publishedFrom: "2026-01-01",
      publishedTo: "2026-06-30",
      mapVisibility: "on",
      hasUpdate: "no",
      draftState: "dismissed",
    });
    expect(params.get("publishedFrom")).toBe("2026-01-01");
    expect(params.get("publishedTo")).toBe("2026-06-30");
    expect(params.get("mapVisibility")).toBe("on");
    expect(params.get("hasUpdate")).toBe("no");
    expect(params.get("draftState")).toBe("dismissed");
  });

  test("formats status tones and content type labels", () => {
    expect(contentStatusTone("published")).toBe("success");
    expect(contentStatusTone("draft")).toBe("warning");
    expect(contentStatusTone("archived")).toBe("muted");
    expect(formatContentTypeLabel("charity_market", "zh")).toBe("慈善市集");
    expect(formatContentTypeLabel("report", "en")).toBe("Report");
  });

  test("writes the content type in the admin's language, in sentence case in English", () => {
    expect(formatContentTypeLabel("rescue_story", "zh")).toBe("救援故事");
    expect(formatContentTypeLabel("event", "zh")).toBe("活動");
    expect(formatContentTypeLabel("rescue_story", "en")).toBe("Rescue story");
    expect(formatContentTypeLabel("charity_market", "en")).toBe("Charity market");
  });

  test("CMS-04: each summary card asks for its own filtered total, never the current page", () => {
    const searches = buildContentSummarySearches({
      q: "  小白 ",
      type: "event",
      status: "archived",
      rescueRegion: "灣仔",
      publishedFrom: "2026-01-01",
      mapVisibility: "on",
      page: 3,
    });
    const published = new URLSearchParams(searches.published);
    const drafts = new URLSearchParams(searches.drafts);
    const rescueStories = new URLSearchParams(searches.rescueStories);

    // One row per request: the response is cheap and only its `total` is read.
    for (const params of [published, drafts, rescueStories]) {
      expect(params.get("page")).toBe("1");
      expect(params.get("pageSize")).toBe("1");
      // The other active filters stay, so the card describes the list being shown.
      expect(params.get("q")).toBe("小白");
      expect(params.get("rescueRegion")).toBe("灣仔");
      expect(params.get("publishedFrom")).toBe("2026-01-01");
      expect(params.get("mapVisibility")).toBe("on");
    }
    expect(published.get("status")).toBe("published");
    expect(published.get("type")).toBe("event");
    expect(drafts.get("status")).toBe("draft");
    expect(rescueStories.get("type")).toBe("rescue_story");
    expect(rescueStories.get("status")).toBe("archived");
  });

  test("CMS-04: the cards show filtered totals even when the response page holds 25 rows", () => {
    // Two pages of data behind a 25-row page: the old code counted page 1 (25 published, 0
    // drafts) and the number changed as staff paged. The total is independent of the page.
    const pageOne = Array.from({ length: 25 }, () => ({ id: "x" }));
    expect(
      contentSummaryTotals({
        published: { total: 40, items: pageOne },
        drafts: { total: 20, items: [] },
        rescueStories: { total: 30, items: pageOne },
      }),
    ).toEqual({ published: 40, drafts: 20, rescueStories: 30 });
  });

  test("CMS-04: a missing response is unknown totals, not a page-derived number", () => {
    expect(
      contentSummaryTotals({
        published: { total: 40 },
        drafts: { total: 20 },
      }),
    ).toBeUndefined();
  });

  test("converts ISO timestamps to datetime-local values without UTC display drift", () => {
    const iso = "2026-06-20T08:30:00.000Z";
    const local = formatIsoForDatetimeLocal(iso);

    expect(parseDatetimeLocalToIso(local)).toBe(iso);
  });

  test("reads and writes datetime-local values on the Hong Kong clock, whatever the browser zone", () => {
    // 08:30Z is 16:30 in Hong Kong; the admin's other screens show it as 16:30 too.
    expect(formatIsoForDatetimeLocal("2026-06-20T08:30:00.000Z")).toBe("2026-06-20T16:30");
    // 00:30 on 1 Jan in Hong Kong is still 31 Dec in UTC.
    expect(parseDatetimeLocalToIso("2027-01-01T00:30")).toBe("2026-12-31T16:30:00.000Z");
    expect(formatIsoForDatetimeLocal("2026-12-31T16:30:00.000Z")).toBe("2027-01-01T00:30");
    expect(parseDatetimeLocalToIso("")).toBeNull();
    expect(parseDatetimeLocalToIso("2027-01-01T00:30Z")).toBeNull();
    expect(parseDatetimeLocalToIso("not a date")).toBeNull();
  });

  test("copies text through an injected clipboard and rejects failures", async () => {
    const writes: string[] = [];
    const clipboard = {
      writeText: async (text: string) => {
        writes.push(text);
      },
    };

    await expect(copyTextToClipboard("小白更新", clipboard)).resolves.toBeUndefined();
    expect(writes).toEqual(["小白更新"]);

    await expect(
      copyTextToClipboard("失敗", {
        writeText: async () => {
          throw new Error("clipboard blocked");
        },
      }),
    ).rejects.toThrow("clipboard blocked");
  });
});

describe("the optional content field labels", () => {
  test("label every optional content field in both languages", () => {
    for (const language of ["zh", "en"] as const) {
      const labels = contentCommonCopy[language].optionalFields;
      expect(Object.keys(labels).sort()).toEqual([
        "ctaLabel",
        "ctaUrl",
        "ogDescription",
        "ogTitle",
        "seoDescription",
        "seoTitle",
      ]);
      for (const label of Object.values(labels)) {
        expect(label.trim().length).toBeGreaterThan(0);
      }
    }
  });
});

describe("suggestSlug", () => {
  test("kebab-cases an ASCII title", () => {
    expect(suggestSlug("Rescue Story: Milo's New Home!")).toBe("rescue-story-milo-s-new-home");
  });
  test("returns an empty string for a purely CJK title (staff must type a slug)", () => {
    expect(suggestSlug("米路的新家")).toBe("");
  });
  test("strips leading/trailing separators and caps length", () => {
    const slug = suggestSlug("  --Hello, World--  " + "x".repeat(220));
    expect(slug.startsWith("hello-world")).toBe(true);
    expect(slug.length).toBeLessThanOrEqual(180);
    expect(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)).toBe(true);
  });
  test("BUG-70: a suggested slug fits the shared limit, so its public story page loads", () => {
    const slug = suggestSlug(`Lucky ${"the brave rescued kitten ".repeat(20)}`);
    expect(slug.length).toBeLessThanOrEqual(CONTENT_SLUG_MAX);
    expect(slug.length).toBeGreaterThan(160);
    expect(publicStorySlugInputSchema.safeParse({ slug }).success).toBe(true);
  });
});

describe("canSetMediaAsCover", () => {
  const updates = [
    { id: "public-update", visibility: "public" as const },
    { id: "internal-update", visibility: "internal" as const },
  ];

  test("BUG-69: an image on an internal update cannot be set as the cover", () => {
    expect(canSetMediaAsCover(updates, "internal-update")).toBe(false);
  });

  test("BUG-69: an image on the whole item or a public update can be the cover", () => {
    expect(canSetMediaAsCover(updates, "")).toBe(true);
    expect(canSetMediaAsCover(updates, "public-update")).toBe(true);
  });
});

describe("social copy drafts", () => {
  const saved: SocialCopyVariant = {
    id: "s1",
    contentItemId: "c1",
    storyUpdateId: null,
    platform: "facebook",
    language: "zh-HK",
    copyText: "下午三點見",
    hashtags: ["adopt", "old"],
    status: "draft",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  test("copies what the card shows, not the stored copy, when a draft is passed", () => {
    expect(
      socialCopyClipboardText(saved, { copyText: "下午五點見", hashtags: ["adopt", "#new"] }),
    ).toBe("下午五點見\n\n#adopt #new");
  });

  test("a read-only card copies the stored copy", () => {
    expect(socialCopyClipboardText(saved)).toBe("下午三點見\n\n#adopt #old");
    expect(socialCopyClipboardText({ ...saved, hashtags: [] })).toBe("下午三點見");
  });

  test("a draft is dirty only while it differs from the saved copy", () => {
    expect(socialCopyDraftIsDirty(saved, "下午三點見", ["adopt", "old"])).toBe(false);
    expect(socialCopyDraftIsDirty(saved, "下午五點見", ["adopt", "old"])).toBe(true);
    expect(socialCopyDraftIsDirty(saved, "下午三點見", ["adopt", "new"])).toBe(true);
    // Reverting the edit makes the card clean again.
    expect(socialCopyDraftIsDirty(saved, "下午五點見", ["adopt", "#old"])).toBe(true);
    expect(socialCopyDraftIsDirty(saved, "下午三點見", ["adopt", "#old"])).toBe(false);
  });

  test("parses the hashtag field the way the card saves it", () => {
    expect(parseSocialHashtags(" adopt, #new   old ")).toEqual(["adopt", "#new", "old"]);
    expect(sameSocialHashtags(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameSocialHashtags(["a", "b"], ["b", "a"])).toBe(false);
  });
});
