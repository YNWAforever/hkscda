import { expect, test } from "bun:test";
import { renderAdminInChinese } from "../i18n/testing";

import { hasPublishablePhoto } from "../animalPublishWarnings";
import { PublishBar } from "./PublishBar";
import { publishGate } from "./publishGate";

const ready = {
  disabled: false,
  pending: false,
  blocked: false,
  published: false,
  previewOffered: true,
  previewed: true,
};

test("publishing waits for a preview of the saved version", () => {
  expect(publishGate({ ...ready, previewed: false })).toEqual({
    canPublish: false,
    needsPreview: true,
  });
  expect(publishGate(ready)).toEqual({ canPublish: true, needsPreview: false });
  // An editor without a preview step is not held back by one.
  expect(publishGate({ ...ready, previewOffered: false, previewed: false }).canPublish).toBe(true);
});

test("the preview hint is not shown when something else already blocks publishing", () => {
  for (const blocker of ["disabled", "blocked", "published"] as const) {
    expect(publishGate({ ...ready, previewed: false, [blocker]: true })).toEqual({
      canPublish: false,
      needsPreview: false,
    });
  }
  expect(publishGate({ ...ready, pending: true }).canPublish).toBe(false);
});

test("an unpreviewed draft says preview comes first", () => {
  const html = markup({ previewed: false });
  expect(html).toContain("請先按「預覽」檢查已儲存版本，才可發布。");
});

test("a version counts as having a photo only through a main photo or an approved one", () => {
  const none = { savedImage: null, savedDraftImage: null };
  expect(hasPublishablePhoto({ ...none, gallery: [] })).toBe(false);
  expect(hasPublishablePhoto({ ...none, gallery: [{ review_status: "pending" }] })).toBe(false);
  expect(hasPublishablePhoto({ ...none, gallery: [{ review_status: "approved" }] })).toBe(true);
  expect(hasPublishablePhoto({ ...none, savedDraftImage: "draft/a.jpg", gallery: [] })).toBe(true);
  expect(hasPublishablePhoto({ ...none, savedImage: "https://x/a.jpg", gallery: [] })).toBe(true);
});

function markup(overrides: Partial<Parameters<typeof PublishBar>[0]> = {}) {
  return renderAdminInChinese(
    <PublishBar
      disabled={false}
      request={{ source: "staff_on_site", note: "" }}
      onRequestChange={() => undefined}
      onPublish={() => undefined}
      onPreview={() => undefined}
      {...overrides}
    />,
  );
}

test("publishes with the staff source selected by default", () => {
  const html = markup();
  expect(html).toContain("職員現場紀錄");
  expect(html).toContain('value="staff_on_site"');
  expect(html).toContain(">發布</button>");
  // The old five-step ceremony is gone: no classification select, no record-review button.
  expect(html).not.toContain("記錄此版本審核");
  expect(html).not.toContain("已核實可發布");
});

test("an unsaved draft disables publishing and says why", () => {
  const html = markup({ disabled: true });
  expect(html).toContain("有未儲存的修改");
  expect(html).toContain("disabled");
});

test("a stale revision and a media copy in progress are reported separately", () => {
  const stale = markup({ stale: true });
  expect(stale).toContain("資料已在其他位置更新");
  const media = markup({ mediaPending: true });
  expect(media).toContain("圖片仍在處理中");
});

test("demo data is recorded without publishing", () => {
  const html = markup({ onMarkUnpublishable: () => undefined });
  expect(html).toContain("標記為示範資料（不可發布）");
  expect(html).toContain("不會發布");
});

test("preview stays available next to publishing", () => {
  const html = markup({ previewed: true });
  expect(html).toContain(">預覽</button>");
  expect(html).toContain("預覽已建立");
});

test("offers the published record's public page after publishing", () => {
  const html = markup({ published: true, publishedHref: "/animals/dog/animal-1" });
  expect(html).toContain('href="/animals/dog/animal-1"');
  expect(html).toContain("查看公開頁面");
});
