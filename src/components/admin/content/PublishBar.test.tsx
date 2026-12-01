import { expect, test } from "bun:test";
import { renderAdminInChinese } from "../i18n/testing";

import { PublishBar } from "./PublishBar";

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
