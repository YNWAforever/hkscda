import { defineAdminCopy } from "../i18n/copy";

export const backlogCopy = defineAdminCopy({
  zh: {
    content: {
      title: "\u6e05\u7406\u4eca\u65e5\u903e\u671f\u5167\u5bb9",
      intro:
        "\u6bcf\u6b21\u8655\u7406\u4e00\u9805\u6700\u65e9\u903e\u671f\u7684\u5167\u5bb9\u3002\u66f4\u65b0\u3001\u6539\u671f\u6216\u5c01\u5b58\u5f8c\uff0c\u6703\u8fd4\u56de\u4e0b\u4e00\u9805\u3002",
      dashboard: "\u8fd4\u56de\u5f85\u8fa6\u7e3d\u89bd",
      restart: "\u91cd\u982d\u5be9\u95b1\u5df2\u8df3\u904e\u7684\u9805\u76ee",
      loading: "\u6b63\u5728\u8f09\u5165\u4e0b\u4e00\u9805\u2026",
      empty: "\u6c92\u6709\u903e\u671f\u5167\u5bb9\u3002",
      remaining: (count: number) => `\u5c1a\u9918 ${count} \u9805`,
      expired: (date: string) => `\u65bc ${date} \u903e\u671f`,
      visibility: {
        published:
          "\u5df2\u767c\u5e03\uff0c\u516c\u958b\u7db2\u7ad9\u53ef\u80fd\u4ecd\u986f\u793a\u6b64\u5167\u5bb9\u3002",
        draft: "\u8349\u7a3f\uff0c\u672a\u516c\u958b\u3002",
        hidden: "\u793a\u7bc4\u5167\u5bb9\uff0c\u4e0d\u6703\u516c\u958b\u3002",
      },
      update: "\u66f4\u65b0\u5167\u5bb9",
      reschedule: "\u66f4\u6539\u767c\u5e03\u65e5\u671f",
      archive: "\u5c01\u5b58",
      archiveConfirm:
        "\u5c01\u5b58\u5f8c\uff0c\u6b64\u5167\u5bb9\u4e0d\u518d\u51fa\u73fe\u65bc\u903e\u671f\u5f85\u8fa6\u3002",
      saved: "\u5df2\u5132\u5b58\uff0c\u6b63\u5728\u8f09\u5165\u4e0b\u4e00\u9805\u3002",
      failed:
        "\u672a\u80fd\u5132\u5b58\u3002\u8acb\u91cd\u65b0\u8f09\u5165\u5f8c\u518d\u8a66\u3002",
    },
    photos: {
      title: "\u6e05\u7406\u4eca\u65e5\u5f85\u88dc\u76f8\u7247",
      intro:
        "\u4e0a\u8f09\u53ea\u5132\u5b58\u70ba\u79c1\u4eba\u8349\u7a3f\uff0c\u4e0d\u6703\u767c\u5e03\u52d5\u7269\u3002\u4e5f\u53ef\u6a19\u8a18\u6c92\u6709\u516c\u958b\u76f8\u7247\uff0c\u6216\u66ab\u6642\u8df3\u904e\u3002",
      dashboard: "\u8fd4\u56de\u5f85\u8fa6\u7e3d\u89bd",
      restart: "\u91cd\u982d\u5be9\u95b1\u5df2\u8df3\u904e\u7684\u52d5\u7269",
      loading: "\u6b63\u5728\u8f09\u5165\u4e0b\u4e00\u96bb\u52d5\u7269\u2026",
      empty: "\u6c92\u6709\u5f85\u88dc\u76f8\u7247\u7684\u52d5\u7269\u3002",
      remaining: (count: number) => `\u5c1a\u9918 ${count} \u96bb`,
      upload: "\u4e0a\u8f09\u76f8\u7247",
      decline: "\u6c92\u6709\u516c\u958b\u76f8\u7247",
      skip: "\u66ab\u6642\u8df3\u904e",
      saved:
        "\u76f8\u7247\u5df2\u5132\u5b58\u70ba\u8349\u7a3f\uff0c\u52d5\u7269\u4ecd\u672a\u767c\u5e03\u3002",
      declined: "\u5df2\u6a19\u8a18\u70ba\u6c92\u6709\u516c\u958b\u76f8\u7247\u3002",
      failed:
        "\u672a\u80fd\u5132\u5b58\u3002\u8acb\u91cd\u65b0\u8f09\u5165\u5f8c\u518d\u8a66\u3002",
      types: { cat: "\u8c93", dog: "\u72d7" },
      states: {
        draft: "\u8349\u7a3f",
        published: "\u5df2\u767c\u5e03",
        unpublished: "\u672a\u767c\u5e03",
      },
    },
  },
  en: {
    content: {
      title: "Clear today's expired content",
      intro:
        "Review the oldest expired item. Updating, rescheduling, or archiving returns to the next item.",
      dashboard: "Back to task overview",
      restart: "Restart skipped items",
      loading: "Loading the next item\u2026",
      empty: "No expired content remains.",
      remaining: (count: number) => `${count} remaining`,
      expired: (date: string) => `Expired ${date}`,
      visibility: {
        published: "Published. The public website may still show this content.",
        draft: "Draft. Not public.",
        hidden: "Demo content. Hidden from the website.",
      },
      update: "Update content",
      reschedule: "Reschedule",
      archive: "Archive",
      archiveConfirm: "Archiving removes this item from the expired backlog.",
      saved: "Saved. Loading the next item.",
      failed: "Could not save. Reload the item and try again.",
    },
    photos: {
      title: "Clear today's missing photos",
      intro:
        "An upload is saved as a private draft and does not publish the animal. You can also mark it as having no public photo or skip it.",
      dashboard: "Back to task overview",
      restart: "Restart skipped items",
      loading: "Loading the next animal\u2026",
      empty: "No animals are waiting for a photo.",
      remaining: (count: number) => `${count} remaining`,
      upload: "Upload photo",
      decline: "No public photo",
      skip: "Skip for now",
      saved: "Photo saved as a draft. The animal was not published.",
      declined: "Marked as having no public photo.",
      failed: "Could not save. Reload the animal and try again.",
      types: { cat: "Cat", dog: "Dog" },
      states: { draft: "Draft", published: "Published", unpublished: "Unpublished" },
    },
  },
});
