import { afterAll, describe, expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";

import type { ContentDetail } from "../../../lib/content/types";
import { renderAdminInChinese } from "../i18n/testing";

const realReactRouter = await import("@tanstack/react-router");

type MockLinkProps = {
  children: ReactNode;
  className?: string;
  to: string;
};

mock.module("@tanstack/react-router", () => ({
  ...realReactRouter,
  useBlocker: () => ({ status: "idle", reset() {}, proceed() {} }),
  Link: ({ children, className, to }: MockLinkProps) => (
    <a data-router-link="true" href={to} className={className}>
      {children}
    </a>
  ),
}));

// Shared order-of-operations log plus injectable failure for the
// createContentMediaWithUpload tests below. Registered here, at module load
// time, so these mocks are in effect before any test's dynamic
// `await import("./ContentEditor")` first resolves that module (matching the
// react-router mock above).
//
// `mock.module` mocks are process-global in Bun's test runner and outlive this
// file: they aren't undone by `mock.restore()`, so an unmocked-back specifier
// here would leak into every other test file (in the same `bun test` run)
// that imports these modules after this one. Capture the real modules first
// so `afterAll` can put them back (see
// src/components/site/sponsorship/pledgeProofUpload.test.ts for the same
// pattern).
// Spread into a plain object: `mock.module` mutates the shared
// module-registry exports object in place, so a bare reference captured here
// would be mutated out from under us the moment the mock below is installed.
const realAdminHttpModule = { ...(await import("../../../lib/admin/http")) };
const realSupabaseModule = { ...(await import("../../../lib/supabase")) };

const uploadCalls: string[] = [];
const uploadFromBucketCalls: string[] = [];
let uploadToSignedUrlError: Error | null = null;
let metadataError: Error | null = null;
const metadataErrorQueue: Error[] = [];

const fetchAdminJsonMock = mock(async (path: string, init?: { method?: string; body?: string }) => {
  if (path.endsWith("/media-upload-target")) {
    uploadCalls.push("target");
    return {
      token: "signed-token",
      path: "content-1/generated-path.jpg",
      bucket: "content-media-private",
      uploadSessionId: "session-1",
    };
  }
  if (path.endsWith("/media")) {
    uploadCalls.push("metadata");
    if (metadataErrorQueue.length) throw metadataErrorQueue.shift();
    if (metadataError) throw metadataError;
    return { id: "media-1" };
  }
  throw new Error(`unexpected fetchAdminJson call: ${init?.method ?? "GET"} ${path}`);
});

const uploadToSignedUrlMock = mock(
  async (_path: string, _token: string, _file: File, _options?: { contentType: string }) => {
    uploadCalls.push("upload");
    return { error: uploadToSignedUrlError };
  },
);

mock.module("../../../lib/admin/http", () => ({
  fetchAdminJson: fetchAdminJsonMock,
  getAdminAccessToken: async () => "test-token",
}));

mock.module("../../../lib/supabase", () => ({
  getSupabaseClient: () => ({
    storage: {
      from: (bucket: string) => {
        uploadFromBucketCalls.push(bucket);
        return { uploadToSignedUrl: uploadToSignedUrlMock };
      },
    },
  }),
  supabase: {},
}));

afterAll(() => {
  mock.module("../../../lib/admin/http", () => realAdminHttpModule);
  mock.module("../../../lib/supabase", () => realSupabaseModule);
});

const content: ContentDetail = {
  id: "content-1",
  slug: "siu-bak-recovery",
  type: "rescue_story",
  title: "小白康復中",
  subtitle: null,
  summary: "小白正在康復。",
  body: "救援故事正文",
  coverMediaId: null,
  coverImageUrl: null,
  status: "draft",
  publishedAt: null,
  ctaLabel: null,
  ctaUrl: null,
  seoTitle: null,
  seoDescription: null,
  ogTitle: null,
  ogDescription: null,
  storyProfile: null,
  latestPublicUpdate: null,
  links: [],
  media: [],
  updates: [],
  socialCopies: [],
  notificationDrafts: [],
  createdAt: "2026-07-05T09:00:00.000Z",
  updatedAt: "2026-07-05T09:00:00.000Z",
};

describe("ContentEditor", () => {
  test("renders authoring controls for story profile, updates, media, and links", async () => {
    const { ContentAuthoringPanels } = await import("./ContentEditor");
    const markup = renderAdminInChinese(
      <QueryClientProvider client={new QueryClient()}>
        <ContentAuthoringPanels
          content={content}
          pending={false}
          onCreateLink={async () => undefined}
          onSaveStoryProfile={async () => undefined}
          onCreateStoryUpdate={async () => undefined}
          onCreateMedia={async () => undefined}
        />
      </QueryClientProvider>,
    );

    expect(markup).toContain("儲存故事設定");
    expect(markup).toContain("新增故事更新");
    expect(markup).toContain("新增媒體");
    expect(markup).toContain("新增關聯紀錄");
    // The manual bucket/path text-entry fields must be gone, replaced by a
    // real file picker.
    expect(markup).toContain('type="file"');
    expect(markup).toContain('accept="image/*"');
    expect(markup).not.toContain("Storage bucket");
    expect(markup).not.toContain("Storage path");
  });

  test("allows internal attachments through private uploads", async () => {
    const { ContentAuthoringPanels } = await import("./ContentEditor");
    const contentWithInternalUpdate: ContentDetail = {
      ...content,
      updates: [
        {
          id: "22222222-2222-4333-8444-555555555555",
          contentItemId: content.id,
          kind: "medical",
          title: "Internal medical note",
          body: null,
          occurredAt: "2026-09-05T00:00:00.000Z",
          visibility: "internal",
          shouldGenerateAdopterDrafts: false,
          media: [],
          createdAt: "2026-09-05T00:00:00.000Z",
          updatedAt: "2026-09-05T00:00:00.000Z",
        },
      ],
    };
    const markup = renderAdminInChinese(
      <QueryClientProvider client={new QueryClient()}>
        <ContentAuthoringPanels
          content={contentWithInternalUpdate}
          pending={false}
          onCreateLink={async () => undefined}
          onSaveStoryProfile={async () => undefined}
          onCreateStoryUpdate={async () => undefined}
          onCreateMedia={async () => undefined}
        />
      </QueryClientProvider>,
    );

    expect(markup).toContain("圖片先儲存為私密媒體");
    expect(markup).toContain(
      '<option value="22222222-2222-4333-8444-555555555555">Internal medical note（內部）</option>',
    );
  });

  test("BUG-68: the slug and title inputs carry the server's pattern and length limits", async () => {
    const { ContentEditor } = await import("./ContentEditor");
    const queryClient = new QueryClient();

    const markup = renderAdminInChinese(
      <QueryClientProvider client={queryClient}>
        <ContentEditor contentId={content.id} initialContent={content} />
      </QueryClientProvider>,
    );
    const inputs = markup.match(/<input[^>]*>/g) ?? [];
    const slug = inputs.find((tag) => tag.includes(`value="${content.slug}"`));
    const title = inputs.find((tag) => tag.includes(`value="${content.title}"`));

    expect(slug).toContain('pattern="[a-z0-9]+(-[a-z0-9]+)*"');
    expect(title).toContain('maxLength="180"');
  });

  test("BUG-73: the text, SEO and OG inputs carry the server's length limits", async () => {
    const { ContentEditor } = await import("./ContentEditor");
    const queryClient = new QueryClient();
    const filled: ContentDetail = {
      ...content,
      subtitle: "subtitle-value",
      ctaLabel: "cta-label-value",
      seoTitle: "seo-title-value",
      seoDescription: "seo-description-value",
      ogTitle: "og-title-value",
      ogDescription: "og-description-value",
    };

    const markup = renderAdminInChinese(
      <QueryClientProvider client={queryClient}>
        <ContentEditor contentId={filled.id} initialContent={filled} />
      </QueryClientProvider>,
    );
    const fields = markup.match(/<(input|textarea)[^>]*>([^<]*<\/textarea>)?/g) ?? [];
    const field = (value: string) => fields.find((tag) => tag.includes(value));

    expect(field('value="subtitle-value"')).toContain('maxLength="180"');
    expect(field('value="cta-label-value"')).toContain('maxLength="60"');
    expect(field('value="seo-title-value"')).toContain('maxLength="120"');
    expect(field('value="seo-description-value"')).toContain('maxLength="320"');
    expect(field('value="og-title-value"')).toContain('maxLength="180"');
    expect(field('value="og-description-value"')).toContain('maxLength="320"');
    expect(field(">救援故事正文</textarea>")).toContain('maxLength="50000"');
    expect(field(">小白正在康復。</textarea>")).toContain('maxLength="320"');
  });

  test("CMS-08: the update body, media caption and internal address/notes carry the server's limits", async () => {
    const { ContentAuthoringPanels } = await import("./ContentEditor");
    const withProfile: ContentDetail = {
      ...content,
      storyProfile: {
        contentItemId: content.id,
        animalType: "cat",
        publicStatus: "medical_care",
        rescueRegion: "灣仔",
        rescueDate: null,
        showOnMap: false,
        publicMapLabel: null,
        publicLat: null,
        publicLng: null,
        internalAddress: "internal-address-value",
        internalLocationNotes: "internal-notes-value",
        isFeatured: false,
      },
    };

    const markup = renderAdminInChinese(
      <QueryClientProvider client={new QueryClient()}>
        <ContentAuthoringPanels
          content={withProfile}
          pending={false}
          onCreateLink={async () => undefined}
          onSaveStoryProfile={async () => undefined}
          onCreateStoryUpdate={async () => undefined}
          onCreateMedia={async () => undefined}
        />
      </QueryClientProvider>,
    );
    const fields = markup.match(/<(input|textarea)[^>]*>([^<]*<\/textarea>)?/g) ?? [];
    const field = (value: string) => fields.find((tag) => tag.includes(value));

    // The story-profile internal address (input) and location notes (textarea).
    expect(field('value="internal-address-value"')).toContain('maxLength="500"');
    expect(field(">internal-notes-value</textarea>")).toContain('maxLength="500"');
    // The story-update body textarea and the media caption input.
    expect(markup.match(/maxLength="20000"/g)).toHaveLength(1);
    expect(markup.match(/maxLength="500"/g)).toHaveLength(3);
  });

  test("CMS-06: an approved revision can be published without another review", async () => {
    const { ContentEditor } = await import("./ContentEditor");
    const reviewed: ContentDetail = {
      ...content,
      revisionId: "55555555-5555-4555-8555-555555555555",
      savedReview: { classification: "approved", evidence: "職員現場紀錄" },
    };

    const markup = renderAdminInChinese(
      <QueryClientProvider client={new QueryClient()}>
        <ContentEditor contentId={reviewed.id} initialContent={reviewed} />
      </QueryClientProvider>,
    );

    expect(markup).toContain(">發布</button>");
    expect(markup).not.toContain("展開來源審核");
    expect(markup).toContain("已核實可發布");
    expect(markup).toContain("職員現場紀錄");
  });

  test("CMS-06: a needs-review revision opens the form with its saved evidence", async () => {
    const { ContentEditor } = await import("./ContentEditor");
    const reviewed: ContentDetail = {
      ...content,
      revisionId: "55555555-5555-4555-8555-555555555555",
      savedReview: { classification: "needs_review", evidence: "待補來源" },
    };

    const markup = renderAdminInChinese(
      <QueryClientProvider client={new QueryClient()}>
        <ContentEditor contentId={reviewed.id} initialContent={reviewed} />
      </QueryClientProvider>,
    );

    expect(markup).not.toContain("展開來源審核");
    expect(markup).toContain("待補來源");
    expect(markup).toContain("來源審核");
  });

  test("uses a router link for returning to the content list", async () => {
    const { ContentEditor } = await import("./ContentEditor");
    const queryClient = new QueryClient();

    const markup = renderAdminInChinese(
      <QueryClientProvider client={queryClient}>
        <ContentEditor contentId={content.id} initialContent={content} />
      </QueryClientProvider>,
    );

    expect(markup).toContain('data-router-link="true"');
    expect(markup).toContain('href="/admin/content"');
    expect(markup).toContain("返回宣傳內容");
  });
});

describe("ContentEditor adopter draft notice", () => {
  test("maps a saved update's draft result to 已建立 2 份通知草稿 and renders it as a status", async () => {
    const { formatAdopterDraftNotice, StoryUpdateDraftNotice } = await import("./ContentEditor");
    const savedUpdate = { id: "u1", notificationDrafts: { created: 2, warning: null } };

    const notice = formatAdopterDraftNotice(savedUpdate.notificationDrafts);

    expect(notice).toBe("已建立 2 份通知草稿");
    expect(renderToStaticMarkup(<StoryUpdateDraftNotice notice={notice} />)).toContain(
      "已建立 2 份通知草稿",
    );
  });

  test("shows the warning text instead of a count when draft generation warns", async () => {
    const { formatAdopterDraftNotice } = await import("./ContentEditor");

    expect(
      formatAdopterDraftNotice({ created: 0, warning: "沒有可聯絡的領養者，已略過通知草稿。" }),
    ).toBe("沒有可聯絡的領養者，已略過通知草稿。");
  });

  test("shows no notice when the update response carries no draft result", async () => {
    const { formatAdopterDraftNotice } = await import("./ContentEditor");

    expect(formatAdopterDraftNotice(undefined)).toBeNull();
    expect(formatAdopterDraftNotice(null)).toBeNull();
    expect(formatAdopterDraftNotice({ created: 0, warning: null })).toBeNull();
  });

  test("renders the notice with a status role", async () => {
    const { StoryUpdateDraftNotice } = await import("./ContentEditor");

    const markup = renderToStaticMarkup(<StoryUpdateDraftNotice notice="已建立 2 份通知草稿" />);

    expect(markup).toContain('role="status"');
    expect(markup).toContain("已建立 2 份通知草稿");
  });
});

describe("createContentMediaWithUpload", () => {
  function mediaForm(file: File) {
    return {
      file,
      storyUpdateId: "",
      altText: "小白在花園",
      caption: "",
      sortOrder: "0",
      isCover: false,
    };
  }

  test("requests a signed upload target, uploads to it, then posts media metadata, in that order", async () => {
    uploadCalls.length = 0;
    uploadFromBucketCalls.length = 0;
    uploadToSignedUrlError = null;
    fetchAdminJsonMock.mockClear();
    uploadToSignedUrlMock.mockClear();

    const { createContentMediaWithUpload } = await import("./ContentEditor");
    const file = new File([new Uint8Array(8)], "photo.jpg", { type: "image/jpeg" });

    const result = await createContentMediaWithUpload("content-1", mediaForm(file), 7);

    expect(result).toEqual({ id: "media-1" });
    expect(uploadCalls).toEqual(["target", "upload", "metadata"]);
    expect(uploadFromBucketCalls).toEqual(["content-media-private"]);

    const targetCall = fetchAdminJsonMock.mock.calls[0];
    expect(targetCall[0]).toBe("/api/admin/content/content-1/media-upload-target");
    expect(targetCall[1]).toMatchObject({ method: "POST" });
    expect(JSON.parse(targetCall[1]?.body ?? "{}")).toMatchObject({ storyUpdateId: null });

    expect(uploadToSignedUrlMock.mock.calls[0]).toEqual([
      "content-1/generated-path.jpg",
      "signed-token",
      file,
      { contentType: "image/jpeg" },
    ]);

    const metadataCall = fetchAdminJsonMock.mock.calls[1];
    expect(metadataCall[0]).toBe("/api/admin/content/content-1/media");
    expect(metadataCall[1]).toMatchObject({ method: "POST" });
    const finalBody = JSON.parse(metadataCall[1]?.body ?? "{}");
    expect(finalBody.uploadSessionId).toBe("session-1");
    expect(finalBody.expectedVersion).toBe(7);
    expect(finalBody.altText).toBe("小白在花園");
  });

  test("never posts media metadata when the signed upload fails", async () => {
    uploadCalls.length = 0;
    uploadToSignedUrlError = new Error("network down");
    fetchAdminJsonMock.mockClear();
    uploadToSignedUrlMock.mockClear();

    const { createContentMediaWithUpload } = await import("./ContentEditor");
    const file = new File([new Uint8Array(8)], "photo.jpg", { type: "image/jpeg" });

    await expect(createContentMediaWithUpload("content-1", mediaForm(file), 7)).rejects.toThrow(
      "network down",
    );

    expect(uploadCalls).toEqual(["target", "upload"]);
    expect(fetchAdminJsonMock).toHaveBeenCalledTimes(1);
  });
});

test("metadata failure retries the same uploaded session without another upload", async () => {
  uploadCalls.length = 0;
  uploadToSignedUrlError = null;
  metadataError = new Error("Synthetic metadata failure");
  const { createContentMediaWithUpload } = await import("./ContentEditor");
  const file = new File([new Uint8Array(8)], "retry.jpg", { type: "image/jpeg" });
  try {
    await expect(
      createContentMediaWithUpload(
        "content-1",
        {
          file,
          storyUpdateId: "",
          altText: "Synthetic",
          caption: "",
          sortOrder: "0",
          isCover: false,
        },
        7,
      ),
    ).rejects.toThrow("metadata failure");
    metadataError = null;
    await createContentMediaWithUpload(
      "content-1",
      {
        file,
        storyUpdateId: "",
        altText: "Synthetic",
        caption: "",
        sortOrder: "0",
        isCover: false,
      },
      7,
    );
    expect(uploadCalls).toEqual(["target", "upload", "metadata", "metadata"]);
  } finally {
    metadataError = null;
    uploadToSignedUrlError = null;
  }
});

test("uncertain successful upload retries verified finalization before uploading again", async () => {
  uploadCalls.length = 0;
  metadataError = null;
  uploadToSignedUrlError = new Error("Synthetic lost upload response");
  const { createContentMediaWithUpload } = await import("./ContentEditor");
  const file = new File([new Uint8Array(8)], "uncertain.jpg", { type: "image/jpeg" });
  const form = {
    file,
    storyUpdateId: "",
    altText: "Synthetic",
    caption: "",
    sortOrder: "0",
    isCover: false,
  };
  try {
    await expect(createContentMediaWithUpload("content-1", form, 7)).rejects.toThrow(
      "lost upload response",
    );
    await expect(createContentMediaWithUpload("content-1", form, 7)).resolves.toEqual({
      id: "media-1",
    });
    expect(uploadCalls).toEqual(["target", "upload", "metadata"]);
  } finally {
    uploadToSignedUrlError = null;
  }
});

test("missing object after uncertain upload retries the same private target then finalizes", async () => {
  uploadCalls.length = 0;
  uploadFromBucketCalls.length = 0;
  metadataError = null;
  uploadToSignedUrlError = new Error("Synthetic failed upload");
  const { createContentMediaWithUpload } = await import("./ContentEditor");
  const file = new File([new Uint8Array(8)], "missing-object.jpg", { type: "image/jpeg" });
  const form = {
    file,
    storyUpdateId: "",
    altText: "Synthetic",
    caption: "",
    sortOrder: "0",
    isCover: false,
  };
  try {
    await expect(createContentMediaWithUpload("content-1", form, 7)).rejects.toThrow(
      "failed upload",
    );
    uploadToSignedUrlError = null;
    metadataErrorQueue.push(Object.assign(new Error("Uploaded object not found"), { status: 404 }));
    await expect(createContentMediaWithUpload("content-1", form, 7)).resolves.toEqual({
      id: "media-1",
    });
    expect(uploadCalls).toEqual(["target", "upload", "metadata", "upload", "metadata"]);
    expect(uploadFromBucketCalls).toEqual(["content-media-private", "content-media-private"]);
    expect(metadataErrorQueue).toHaveLength(0);
  } finally {
    metadataErrorQueue.length = 0;
    metadataError = null;
    uploadToSignedUrlError = null;
  }
});

function sessionExpired() {
  return Object.assign(new Error("Content lifecycle operation failed"), {
    status: 422,
    code: "session_expired",
  });
}

test("BUG-69: a retry after an expired upload session starts a new session", async () => {
  uploadCalls.length = 0;
  metadataError = null;
  uploadToSignedUrlError = null;
  const { createContentMediaWithUpload } = await import("./ContentEditor");
  const file = new File([new Uint8Array(8)], "expired.jpg", { type: "image/jpeg" });
  const form = {
    file,
    storyUpdateId: "",
    altText: "Synthetic",
    caption: "",
    sortOrder: "0",
    isCover: false,
  };
  try {
    metadataErrorQueue.push(sessionExpired());
    await expect(createContentMediaWithUpload("content-1", form, 7)).rejects.toMatchObject({
      code: "session_expired",
    });
    await expect(createContentMediaWithUpload("content-1", form, 7)).resolves.toEqual({
      id: "media-1",
    });
    // The retry asks for a new upload target and uploads again instead of finalizing the
    // expired session a second time.
    expect(uploadCalls).toEqual(["target", "upload", "metadata", "target", "upload", "metadata"]);
  } finally {
    metadataErrorQueue.length = 0;
  }
});

test("BUG-69: an uncertain upload whose session expired is retried in a new session", async () => {
  uploadCalls.length = 0;
  metadataError = null;
  uploadToSignedUrlError = new Error("Synthetic lost upload response");
  const { createContentMediaWithUpload } = await import("./ContentEditor");
  const file = new File([new Uint8Array(8)], "expired-uncertain.jpg", { type: "image/jpeg" });
  const form = {
    file,
    storyUpdateId: "",
    altText: "Synthetic",
    caption: "",
    sortOrder: "0",
    isCover: false,
  };
  try {
    await expect(createContentMediaWithUpload("content-1", form, 7)).rejects.toThrow(
      "lost upload response",
    );
    uploadToSignedUrlError = null;
    metadataErrorQueue.push(sessionExpired());
    await expect(createContentMediaWithUpload("content-1", form, 7)).resolves.toEqual({
      id: "media-1",
    });
    expect(uploadCalls).toEqual(["target", "upload", "metadata", "target", "upload", "metadata"]);
  } finally {
    metadataErrorQueue.length = 0;
    uploadToSignedUrlError = null;
  }
});
