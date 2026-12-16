import { describe, expect, mock, spyOn, test } from "bun:test";
import { createContentHandlers } from "./http.server";
import type { AdopterNotificationRecipient } from "./notificationDrafts";
import { contentServerMessageText } from "./serverMessages";
import {
  ContentNotPublishedError,
  ContentUpdateNotPublishedError,
  createContentService,
  type ContentRepository,
} from "./service";
import type { ContentDetail, RecipientNotificationDraft, StoryUpdate } from "./types";

type ContentService = ReturnType<typeof createContentService>;

type ContentOverride = Partial<ContentDetail>;

const storyUpdateId = "22222222-2222-4333-8444-555555555555";
const missingStoryUpdateId = "33333333-3333-4333-8444-555555555555";

const publicStoryUpdate: StoryUpdate = {
  id: storyUpdateId,
  contentItemId: "content-1",
  kind: "medical",
  title: "已完成疫苗接種",
  body: "小白現於暫養家庭康復中。",
  occurredAt: "2026-07-05T10:00:00.000Z",
  visibility: "public",
  shouldGenerateAdopterDrafts: true,
  media: [],
  createdAt: "2026-07-05T10:00:00.000Z",
  updatedAt: "2026-07-05T10:00:00.000Z",
};

const detail: ContentDetail = {
  id: "content-1",
  slug: "siu-bak-recovery",
  type: "rescue_story",
  title: "小白康復中",
  subtitle: null,
  summary: "小白正在康復。",
  body: "救援故事正文",
  coverMediaId: "media-1",
  coverImageUrl: "https://example.test/cover.jpg",
  status: "draft",
  publishedAt: "2026-07-05T10:00:00.000Z",
  // A draft of a story already published under the same slug: social copy and adopter drafts
  // need a published story to link to (BUG-66).
  publishedSlug: "siu-bak-recovery",
  ctaLabel: "支持救援",
  ctaUrl: "/donate",
  seoTitle: null,
  seoDescription: null,
  ogTitle: null,
  ogDescription: null,
  storyProfile: {
    contentItemId: "content-1",
    animalType: "cat",
    publicStatus: "medical_care",
    rescueRegion: "灣仔",
    rescueDate: "2026-07-01",
    showOnMap: false,
    publicMapLabel: null,
    publicLat: null,
    publicLng: null,
    internalAddress: null,
    internalLocationNotes: null,
    isFeatured: true,
  },
  latestPublicUpdate: null,
  links: [],
  media: [],
  updates: [],
  socialCopies: [],
  notificationDrafts: [],
  createdAt: "2026-07-05T09:00:00.000Z",
  updatedAt: "2026-07-05T09:00:00.000Z",
};

function createRepo(overrides: Partial<ContentRepository> = {}) {
  const auditLogs: Parameters<ContentRepository["insertAuditLog"]>[0][] = [];
  const socialCopies: Parameters<ContentRepository["insertSocialCopies"]>[0] = [];
  const notificationDrafts: Parameters<ContentRepository["insertNotificationDrafts"]>[0] = [];

  const repo: ContentRepository = {
    listPublicContent: async () => ({ items: [detail], total: 1 }),
    listPublicStoriesPage: async () => ({ items: [detail], total: 1, points: [] }),
    // The public read only returns published snapshots (BUG-66 checks the status it gets). Its
    // updates are the published revision's, which is what the update-specific copy quotes.
    getPublicContentBySlug: async () => ({
      ...detail,
      status: "published",
      updates: [publicStoryUpdate],
    }),
    listPublicMapStories: async () => [],
    listAdminContent: async () => ({ items: [detail], total: 1 }),
    listAdminContentTotal: async () => 1,
    getAdminContent: async () => detail,
    createContent: async () => "content-1",
    updateContent: async () => detail,
    publishContent: async () => ({ ...detail, status: "published" }),
    archiveContent: async () => ({ ...detail, status: "archived" }),
    upsertStoryProfile: async () => detail,
    createStoryUpdate: async () => storyUpdateId,
    createContentMedia: async () => "media-2",
    createSignedUploadUrl: async (objectPath) => ({ token: "upload-token", path: objectPath }),
    createContentLink: async () => "link-1",
    searchLinks: async () => [],
    insertSocialCopies: async (rows) => {
      socialCopies.push(...rows);
    },
    getStoryUpdate: async (id) => (id === storyUpdateId ? publicStoryUpdate : null),
    listNotificationDraftKeys: async () => [],
    resolveAdopterRecipients: async () => [
      {
        adoptionCaseId: "case-1",
        supporterId: "supporter-1",
        name: "陳小姐",
        email: "ada@example.com",
        phone: "91234567",
      },
    ],
    insertNotificationDrafts: async (rows) => {
      notificationDrafts.push(...rows);
    },
    updateNotificationDraftStatus: async () => undefined,
    updateSocialCopy: async () => undefined,
    updateSocialCopyStatus: async () => undefined,
    insertAuditLog: async (row) => {
      auditLogs.push(row);
    },
    ...overrides,
  };

  return { repo, auditLogs, socialCopies, notificationDrafts };
}

function buildService({
  content,
  storyUpdate,
  recipients,
  recipientsError,
  draftKeys,
  insertNotificationDrafts,
  mediaLifecycle,
  searchLinks,
  updateSocialCopy,
}: {
  content?: ContentOverride;
  storyUpdate?: Partial<StoryUpdate>;
  recipients?: AdopterNotificationRecipient[];
  recipientsError?: Error;
  draftKeys?: Array<{ channel: string; recipientContact: string }>;
  insertNotificationDrafts?: ContentRepository["insertNotificationDrafts"];
  searchLinks?: ContentRepository["searchLinks"];
  updateSocialCopy?: ContentRepository["updateSocialCopy"];
  mediaLifecycle?: {
    publish: (command: unknown) => Promise<{ version: number; revisionId: string }>;
  };
} = {}) {
  const overrides: Partial<ContentRepository> = {
    getAdminContent: async () => ({ ...detail, ...content }) as ContentDetail,
  };
  if (storyUpdate) {
    const update: StoryUpdate = { ...publicStoryUpdate, ...storyUpdate };
    overrides.getStoryUpdate = async () => update;
    overrides.createStoryUpdate = mock(async () => update.id);
  }
  if (recipientsError) {
    overrides.resolveAdopterRecipients = async () => {
      throw recipientsError;
    };
  } else if (recipients) {
    overrides.resolveAdopterRecipients = async () => recipients;
  }
  if (draftKeys) {
    overrides.listNotificationDraftKeys = async () => draftKeys;
  }
  if (insertNotificationDrafts) {
    overrides.insertNotificationDrafts = insertNotificationDrafts;
  }
  if (searchLinks) {
    overrides.searchLinks = searchLinks;
  }
  if (updateSocialCopy) {
    overrides.updateSocialCopy = updateSocialCopy;
  }

  const { repo } = createRepo(overrides);
  const service: ContentService = createContentService({
    repo,
    publicBaseUrl: "https://example.test",
    mediaLifecycle: mediaLifecycle as unknown as Parameters<
      typeof createContentService
    >[0]["mediaLifecycle"],
  });
  return { service, repo };
}

describe("createContentService", () => {
  test("rejects an explicit published status before creating content", async () => {
    let createCalled = false;
    const { repo } = createRepo({
      createContent: async () => {
        createCalled = true;
        return "content-1";
      },
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.createContent({
        actorUserId: "admin-user",
        input: {
          type: "rescue_story",
          slug: "missing-publish-prerequisites",
          title: "Missing prerequisites",
          summary: "No cover image or story profile exists.",
          status: "published",
        },
      }),
    ).rejects.toThrow("Content items must be created as drafts");
    expect(createCalled).toBe(false);
  });

  test("creates draft content when status is omitted", async () => {
    let persistedStatus: string | undefined;
    const { repo } = createRepo({
      createContent: async (input) => {
        persistedStatus = input.status;
        return "content-1";
      },
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.createContent({
        actorUserId: "admin-user",
        input: {
          type: "rescue_story",
          slug: "new-rescue-story",
          title: "New rescue story",
          summary: "Draft story summary.",
        },
      }),
    ).resolves.toEqual({ id: "content-1" });
    expect(persistedStatus).toBe("draft");
  });

  test("blocks publishing invalid content with field-level issues", async () => {
    const { repo } = createRepo({
      getAdminContent: async () => ({ ...detail, coverMediaId: null, coverImageUrl: null }),
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.publishContent({ actorUserId: "admin-user", contentId: "content-1" }),
    ).rejects.toMatchObject({
      name: "ContentValidationError",
      issues: [
        {
          field: "coverMediaId",
          message: "Cover image is required before publishing",
        },
      ],
    });
  });

  test("treats an unpublished public detail as not found", async () => {
    const { repo } = createRepo({
      getPublicContentBySlug: async () => ({ ...detail, status: "draft" }),
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    expect(await service.getPublicContentBySlug("siu-bak-recovery")).toBeNull();
  });

  test("publishes valid content and audits the action", async () => {
    const { repo, auditLogs } = createRepo();
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    const published = await service.publishContent({
      actorUserId: "admin-user",
      contentId: "content-1",
    });

    expect(published.status).toBe("published");
    expect(auditLogs).toContainEqual(
      expect.objectContaining({
        actor_user_id: "admin-user",
        action: "content.publish",
        entity: "content_item",
        entity_id: "content-1",
      }),
    );
  });

  test("publishContent returns field-level issues for an incomplete draft", async () => {
    const publish = mock(async () => ({ version: 1, revisionId: "r1" }));
    const { service } = buildService({
      content: { summary: "", coverMediaId: null, coverImageUrl: null },
      mediaLifecycle: { publish },
    });

    await expect(
      service.publishContent({ actorUserId: "u1", contentId: "content-1", input: {} }),
    ).rejects.toMatchObject({
      name: "ContentValidationError",
      issues: expect.arrayContaining([expect.objectContaining({ field: "summary" })]),
    });
    expect(publish).not.toHaveBeenCalled();
  });

  test("publishContent publishes a complete draft", async () => {
    const publish = mock(async () => ({ version: 2, revisionId: "r2" }));
    const { service } = buildService({
      content: {},
      mediaLifecycle: { publish },
    });

    await service.publishContent({ actorUserId: "u1", contentId: "content-1", input: {} });

    expect(publish).toHaveBeenCalled();
  });

  test("sets published_at before a legacy publish that lacks it", async () => {
    const updates: Parameters<ContentRepository["updateContent"]>[1][] = [];
    const { repo } = createRepo({
      getAdminContent: async () => ({ ...detail, publishedAt: null }),
      updateContent: async (_id, input) => {
        updates.push(input);
        return { ...detail, publishedAt: input.publishedAt ?? null };
      },
    });
    const publishedIds: string[] = [];
    repo.publishContent = async (id) => {
      publishedIds.push(id);
      return { ...detail, status: "published" };
    };
    const service = createContentService({
      repo,
      publicBaseUrl: "https://example.test",
      now: () => new Date("2026-07-06T00:00:00.000Z"),
    });

    await service.publishContent({ actorUserId: "admin-user", contentId: "content-1" });

    expect(updates).toEqual([{ publishedAt: "2026-07-06T00:00:00.000Z" }]);
    expect(publishedIds).toEqual(["content-1"]);
  });

  test("does not overwrite an existing published_at on a legacy publish", async () => {
    let updateCalled = false;
    const { repo } = createRepo({
      updateContent: async () => {
        updateCalled = true;
        return detail;
      },
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await service.publishContent({ actorUserId: "admin-user", contentId: "content-1" });

    expect(updateCalled).toBe(false);
  });

  test("validates direct content updates that try to publish", async () => {
    let updateCalled = false;
    const { repo } = createRepo({
      getAdminContent: async () => ({ ...detail, coverMediaId: null, coverImageUrl: null }),
      updateContent: async () => {
        updateCalled = true;
        return detail;
      },
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.updateContent({
        actorUserId: "admin-user",
        contentId: "content-1",
        input: { status: "published" },
      }),
    ).rejects.toMatchObject({
      name: "ContentValidationError",
      issues: [
        {
          field: "coverMediaId",
          message: "Cover image is required before publishing",
        },
      ],
    });
    expect(updateCalled).toBe(false);
  });

  test("sets published_at when a direct update publishes content without it", async () => {
    const updates: Parameters<ContentRepository["updateContent"]>[1][] = [];
    const { repo } = createRepo({
      getAdminContent: async () => ({ ...detail, status: "draft", publishedAt: null }),
      updateContent: async (_id, input) => {
        updates.push(input);
        return { ...detail, status: "published", publishedAt: input.publishedAt ?? null };
      },
    });
    const service = createContentService({
      repo,
      publicBaseUrl: "https://example.test",
      now: () => new Date("2026-07-06T00:00:00.000Z"),
    });

    await service.updateContent({
      actorUserId: "admin-user",
      contentId: "content-1",
      input: { status: "published" },
    });

    expect(updates).toEqual([{ status: "published", publishedAt: "2026-07-06T00:00:00.000Z" }]);
  });

  test("generates social copy and adopter notification drafts", async () => {
    const { repo, socialCopies, notificationDrafts } = createRepo();
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await service.generateSocialCopy({
      actorUserId: "admin-user",
      contentId: "content-1",
      input: { storyUpdateId },
    });
    await service.generateNotificationDrafts({
      actorUserId: "admin-user",
      storyUpdateId,
    });

    expect(socialCopies).toHaveLength(3);
    expect(notificationDrafts).toHaveLength(2);
  });

  // Every other mutation on this service audits (content.create, content.publish,
  // content.media.create, ...). These four resolved actorUserId all the way from
  // requireAdmin and then dropped it with `void actorUserId`, so a staff member
  // could draft outbound social copy, generate notification drafts addressed to
  // adopters, and move both toward "sent" without leaving any record of who did it.
  test("audits generated social copy", async () => {
    const { repo, auditLogs } = createRepo();
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await service.generateSocialCopy({
      actorUserId: "admin-user",
      contentId: "content-1",
      input: { storyUpdateId },
    });

    expect(auditLogs).toContainEqual(
      expect.objectContaining({
        actor_user_id: "admin-user",
        action: "content.social_copy.generate",
        entity: "social_copy_variant",
        entity_id: "content-1",
      }),
    );
  });

  test("audits social copy status changes", async () => {
    const { repo, auditLogs } = createRepo();
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    // "copied" is the outbound moment — staff lifting the text out to post it.
    await service.updateSocialCopyStatus({
      actorUserId: "admin-user",
      copyId: "copy-1",
      input: { status: "copied" },
    });

    expect(auditLogs).toContainEqual(
      expect.objectContaining({
        actor_user_id: "admin-user",
        action: "content.social_copy.status",
        entity: "social_copy_variant",
        entity_id: "copy-1",
        detail: { status: "copied" },
      }),
    );
  });

  test("updateSocialCopy persists edited text and hashtags", async () => {
    const updateSocialCopy = mock(async () => {});
    const { service } = buildService({ updateSocialCopy });
    await service.updateSocialCopy({
      actorUserId: "u1",
      copyId: "copy-1",
      input: { copyText: "新文案", hashtags: ["領養"] },
    });
    expect(updateSocialCopy).toHaveBeenCalledWith("copy-1", {
      copyText: "新文案",
      hashtags: ["領養"],
    });
  });

  test("uses transactional promotion writes when the repository provides them", async () => {
    const calls: string[] = [];
    const { repo } = createRepo({
      insertSocialCopies: async () => {
        throw new Error("non-atomic social insert");
      },
      insertNotificationDrafts: async () => {
        throw new Error("non-atomic draft insert");
      },
      updateSocialCopyStatus: async () => {
        throw new Error("non-atomic social status");
      },
      updateNotificationDraftStatus: async () => {
        throw new Error("non-atomic draft status");
      },
      insertAuditLog: async () => {
        throw new Error("non-atomic audit");
      },
      generateSocialCopiesWithAudit: async () => {
        calls.push("social-create");
        return 3;
      },
      generateNotificationDraftsWithAudit: async () => {
        calls.push("draft-create");
        return 2;
      },
      updateSocialCopyStatusWithAudit: async () => {
        calls.push("social-status");
      },
      updateNotificationDraftStatusWithAudit: async () => {
        calls.push("draft-status");
      },
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await service.generateSocialCopy({
      actorUserId: "admin-user",
      contentId: "content-1",
      input: { storyUpdateId },
    });
    const draftResult = await service.generateNotificationDrafts({
      actorUserId: "admin-user",
      storyUpdateId,
    });
    await service.updateSocialCopyStatus({
      actorUserId: "admin-user",
      copyId: "copy-1",
      input: { status: "copied" },
    });
    await service.updateNotificationDraftStatus({
      actorUserId: "admin-user",
      draftId: "draft-1",
      input: { status: "sent_manually" },
    });

    expect(draftResult.count).toBe(2);
    expect(calls).toEqual(["social-create", "draft-create", "social-status", "draft-status"]);
  });
  test("does not re-draft a delivery target that already has a draft for this update", async () => {
    // The panel's generate button appends on every press. An operator who
    // presses it twice gets two drafts addressed to the same adopter, copies
    // both, and sends the same message to a real person twice.
    //
    // One recipient with an email and a phone is two delivery targets. With the
    // email target already drafted, regenerating should produce the whatsapp
    // one and nothing else.
    const existing: RecipientNotificationDraft = {
      id: "draft-existing",
      storyUpdateId,
      contentItemId: "content-1",
      adoptionCaseId: "case-1",
      supporterId: "supporter-1",
      channel: "email",
      recipientName: "陳小姐",
      recipientContact: "ada@example.com",
      subject: "小白康復中 近況更新：已完成疫苗接種",
      body: "已產生的草稿",
      status: "draft",
      createdAt: "2026-07-05T11:00:00.000Z",
      updatedAt: "2026-07-05T11:00:00.000Z",
    };

    const { repo, notificationDrafts } = createRepo({
      getAdminContent: async () => ({ ...detail, notificationDrafts: [existing] }),
      listNotificationDraftKeys: async () => [
        { channel: "email", recipientContact: "ada@example.com" },
      ],
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    const result = await service.generateNotificationDrafts({
      actorUserId: "admin-user",
      storyUpdateId,
    });

    expect(notificationDrafts).toHaveLength(1);
    expect(notificationDrafts[0]?.channel).toBe("whatsapp");
    expect(notificationDrafts[0]?.recipientContact).toBe("91234567");
    expect(result.count).toBe(1);
  });

  test("dedupes against the full draft-key set, not the 20-row admin window", async () => {
    // getAdminContent slices notificationDrafts to 20 rows, so an update with
    // more than 20 drafts could hide the matching key and re-draft a real
    // person. The repository key lookup returns every draft for this update.
    const window = Array.from({ length: 20 }, (_, index) => ({
      id: `draft-${index}`,
      storyUpdateId: "other-update",
      contentItemId: "content-1",
      adoptionCaseId: "case-1",
      supporterId: "supporter-1",
      channel: "email" as const,
      recipientName: "陳小姐",
      recipientContact: `other-${index}@example.com`,
      subject: null,
      body: "已產生的草稿",
      status: "draft" as const,
      createdAt: "2026-07-05T11:00:00.000Z",
      updatedAt: "2026-07-05T11:00:00.000Z",
    }));
    const { repo, notificationDrafts } = createRepo({
      getAdminContent: async () => ({ ...detail, notificationDrafts: window }),
      listNotificationDraftKeys: async () => [
        { channel: "email", recipientContact: "ada@example.com" },
      ],
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    const result = await service.generateNotificationDrafts({
      actorUserId: "admin-user",
      storyUpdateId,
    });

    expect(notificationDrafts).toHaveLength(1);
    expect(notificationDrafts[0]?.channel).toBe("whatsapp");
    expect(result.count).toBe(1);
  });

  test("still drafts an adopter added since the last generation", async () => {
    // Guard, not a driver: this passed the moment the filter above existed.
    // It is here because the tempting wrong fix — make the whole call a no-op
    // once any draft exists — also satisfies the test above, and would leave
    // newly-adopted animals' families silently never notified.
    const drafted: RecipientNotificationDraft = {
      id: "draft-existing",
      storyUpdateId,
      contentItemId: "content-1",
      adoptionCaseId: "case-1",
      supporterId: "supporter-1",
      channel: "email",
      recipientName: "陳小姐",
      recipientContact: "ada@example.com",
      subject: null,
      body: "已產生的草稿",
      status: "sent_manually",
      createdAt: "2026-07-05T11:00:00.000Z",
      updatedAt: "2026-07-05T11:00:00.000Z",
    };

    const { repo, notificationDrafts } = createRepo({
      getAdminContent: async () => ({ ...detail, notificationDrafts: [drafted] }),
      listNotificationDraftKeys: async () => [
        { channel: "email", recipientContact: "ada@example.com" },
      ],
      resolveAdopterRecipients: async () => [
        {
          adoptionCaseId: "case-1",
          supporterId: "supporter-1",
          name: "陳小姐",
          email: "ada@example.com",
          phone: null,
        },
        {
          adoptionCaseId: "case-2",
          supporterId: "supporter-2",
          name: "李先生",
          email: "lee@example.com",
          phone: null,
        },
      ],
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await service.generateNotificationDrafts({ actorUserId: "admin-user", storyUpdateId });

    expect(notificationDrafts).toHaveLength(1);
    expect(notificationDrafts[0]?.recipientContact).toBe("lee@example.com");
  });

  test("audits generated adopter notification drafts", async () => {
    const { repo, auditLogs } = createRepo();
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await service.generateNotificationDrafts({ actorUserId: "admin-user", storyUpdateId });

    // Drafting messages addressed to adopters touches recipient PII — the row
    // count is the part a later reviewer actually needs.
    expect(auditLogs).toContainEqual(
      expect.objectContaining({
        actor_user_id: "admin-user",
        action: "content.notification_draft.generate",
        entity: "recipient_notification_draft",
        entity_id: storyUpdateId,
        detail: { count: 2 },
      }),
    );
  });

  test("audits notification draft status changes", async () => {
    const { repo, auditLogs } = createRepo();
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    // sent_manually is the transition that most needs a name attached to it:
    // it asserts a message actually went out to an adopter.
    await service.updateNotificationDraftStatus({
      actorUserId: "admin-user",
      draftId: "draft-1",
      input: { status: "sent_manually" },
    });

    expect(auditLogs).toContainEqual(
      expect.objectContaining({
        actor_user_id: "admin-user",
        action: "content.notification_draft.status",
        entity: "recipient_notification_draft",
        entity_id: "draft-1",
        detail: { status: "sent_manually" },
      }),
    );
  });

  test("rejects invalid social copy story update ids", async () => {
    const { repo } = createRepo();
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.generateSocialCopy({
        actorUserId: "admin-user",
        contentId: "content-1",
        input: { storyUpdateId: "update-1" },
      }),
    ).rejects.toThrow();
  });

  test("rejects social copy generation when story update is not found", async () => {
    const { repo } = createRepo();
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.generateSocialCopy({
        actorUserId: "admin-user",
        contentId: "content-1",
        input: { storyUpdateId: missingStoryUpdateId },
      }),
    ).rejects.toThrow("Story update not found");
  });

  test("rejects social copy generation for another content item's update", async () => {
    const { repo } = createRepo({
      getStoryUpdate: async () => ({
        id: storyUpdateId,
        contentItemId: "content-2",
        kind: "medical",
        title: "已完成疫苗接種",
        body: "小白現於暫養家庭康復中。",
        occurredAt: "2026-07-05T10:00:00.000Z",
        visibility: "public",
        shouldGenerateAdopterDrafts: true,
        media: [],
        createdAt: "2026-07-05T10:00:00.000Z",
        updatedAt: "2026-07-05T10:00:00.000Z",
      }),
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.generateSocialCopy({
        actorUserId: "admin-user",
        contentId: "content-1",
        input: { storyUpdateId },
      }),
    ).rejects.toThrow("Story update does not belong to this content item");
  });

  test("rejects social copy generation for internal story updates", async () => {
    const { repo, socialCopies } = createRepo({
      getStoryUpdate: async () => ({ ...publicStoryUpdate, visibility: "internal" }),
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.generateSocialCopy({
        actorUserId: "admin-user",
        contentId: "content-1",
        input: { storyUpdateId },
      }),
    ).rejects.toThrow("Internal story updates cannot generate outbound content");
    expect(socialCopies).toEqual([]);
  });

  test("rejects adopter notification drafts for internal story updates", async () => {
    const { repo, notificationDrafts } = createRepo({
      getStoryUpdate: async () => ({ ...publicStoryUpdate, visibility: "internal" }),
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.generateNotificationDrafts({
        actorUserId: "admin-user",
        storyUpdateId,
      }),
    ).rejects.toThrow("Internal story updates cannot generate outbound content");
    expect(notificationDrafts).toEqual([]);
  });

  test("upserts Story Wall settings and audits the profile change", async () => {
    const { repo, auditLogs } = createRepo();
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await service.upsertStoryProfile({
      actorUserId: "admin-user",
      contentId: "content-1",
      input: {
        animalType: "cat",
        publicStatus: "medical_care",
        rescueRegion: "灣仔",
        rescueDate: "2026-07-01",
        showOnMap: true,
        publicMapLabel: "灣仔區",
        publicLat: 22.277,
        publicLng: 114.173,
        internalAddress: "internal address",
        internalLocationNotes: "internal notes",
        isFeatured: true,
      },
    });

    expect(auditLogs).toContainEqual(
      expect.objectContaining({
        action: "content.story_profile.upsert",
        entity: "rescue_story_profile",
        entity_id: "content-1",
      }),
    );
  });

  test("creates story updates, media, and linked records with audit logs", async () => {
    const { repo, auditLogs } = createRepo();
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.createStoryUpdate({
        actorUserId: "admin-user",
        contentId: "content-1",
        input: {
          kind: "medical",
          title: "覆診完成",
          body: "小白情況穩定。",
          occurredAt: "2026-07-05T10:00:00.000Z",
          visibility: "public",
          shouldGenerateAdopterDrafts: true,
        },
      }),
    ).resolves.toEqual({
      id: storyUpdateId,
      notificationDrafts: { created: 2, warning: null },
    });
    await expect(
      service.createContentMedia({
        actorUserId: "admin-user",
        contentId: "content-1",
        input: {
          storyUpdateId,
          storagePath: "stories/siu-bak/checkup.jpg",
          altText: "小白覆診照片",
          caption: "覆診完成",
          sortOrder: 1,
          isCover: true,
        },
      }),
    ).resolves.toEqual({ id: "media-2" });
    await expect(
      service.createContentLink({
        actorUserId: "admin-user",
        contentId: "content-1",
        input: {
          linkedType: "adoption_case",
          linkedId: "44444444-4444-4333-8444-555555555555",
          relationship: "adopter",
        },
      }),
    ).resolves.toEqual({ id: "link-1" });

    expect(auditLogs.map((row) => row.action)).toEqual(
      expect.arrayContaining([
        "content.story_update.create",
        "content.media.create",
        "content.link.create",
      ]),
    );
  });

  test("rejects media registration for an internal story update", async () => {
    let createMediaCalled = false;
    const { repo } = createRepo({
      getStoryUpdate: async () => ({ ...publicStoryUpdate, visibility: "internal" }),
      createContentMedia: async () => {
        createMediaCalled = true;
        return "media-2";
      },
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.createContentMedia({
        actorUserId: "admin-user",
        contentId: "content-1",
        input: {
          storyUpdateId,
          storagePath: "content-1/internal.jpg",
          altText: "Internal note attachment",
        },
      }),
    ).rejects.toThrow("Internal story updates cannot use public content media");
    expect(createMediaCalled).toBe(false);
  });
});

describe("createContentService createStoryUpdate adopter drafts", () => {
  test("saving an update with the toggle creates adopter drafts", async () => {
    const inserted: unknown[] = [];
    const { service } = buildService({
      content: {},
      storyUpdate: {
        id: "u1",
        contentItemId: "c1",
        visibility: "public",
        title: "救起",
        body: "近況",
        shouldGenerateAdopterDrafts: true,
      },
      recipients: [
        {
          adoptionCaseId: "a1",
          supporterId: "s1",
          name: "陳太",
          email: "adopter@example.test",
          phone: null,
        },
      ],
      insertNotificationDrafts: async (rows) => {
        inserted.push(...rows);
      },
    });
    const result = await service.createStoryUpdate({
      actorUserId: "u1",
      contentId: "c1",
      input: {
        kind: "care",
        title: "救起",
        occurredAt: "2026-09-14T00:00:00.000Z",
        visibility: "public",
        shouldGenerateAdopterDrafts: true,
      },
    });
    expect(result.notificationDrafts.created).toBe(1);
    expect(result.notificationDrafts.warning).toBeNull();
    expect(inserted).toHaveLength(1);
  });

  test("no resolvable recipients still saves the update and warns", async () => {
    const { service } = buildService({
      content: {},
      storyUpdate: {
        id: "u1",
        contentItemId: "c1",
        visibility: "public",
        title: "救起",
        body: null,
        shouldGenerateAdopterDrafts: true,
      },
      recipients: [],
    });
    const result = await service.createStoryUpdate({
      actorUserId: "u1",
      contentId: "c1",
      input: {
        kind: "care",
        title: "救起",
        occurredAt: "2026-09-14T00:00:00.000Z",
        visibility: "public",
        shouldGenerateAdopterDrafts: true,
      },
    });
    expect(result.id).toBeTruthy();
    expect(result.notificationDrafts.created).toBe(0);
    expect(result.notificationDrafts.warning).toBeTruthy();
  });

  test("a generation failure does not throw and the update is saved", async () => {
    const { service, repo } = buildService({
      content: {},
      storyUpdate: {
        id: "u1",
        contentItemId: "c1",
        visibility: "public",
        title: "救起",
        body: null,
        shouldGenerateAdopterDrafts: true,
      },
      recipientsError: new Error("boom"),
    });
    const result = await service.createStoryUpdate({
      actorUserId: "u1",
      contentId: "c1",
      input: {
        kind: "care",
        title: "救起",
        occurredAt: "2026-09-14T00:00:00.000Z",
        visibility: "public",
        shouldGenerateAdopterDrafts: true,
      },
    });
    expect(result.notificationDrafts.created).toBe(0);
    expect(result.notificationDrafts.warning).toBeTruthy();
    expect(repo.createStoryUpdate).toHaveBeenCalled();
  });

  test("an existing draft for the same update/contact is not regenerated", async () => {
    const { service } = buildService({
      content: {},
      draftKeys: [{ channel: "email", recipientContact: "adopter@example.test" }],
      storyUpdate: {
        id: "u1",
        contentItemId: "c1",
        visibility: "public",
        title: "救起",
        body: null,
        shouldGenerateAdopterDrafts: true,
      },
      recipients: [
        {
          adoptionCaseId: "a1",
          supporterId: "s1",
          name: "陳太",
          email: "adopter@example.test",
          phone: null,
        },
      ],
    });
    const result = await service.createStoryUpdate({
      actorUserId: "u1",
      contentId: "c1",
      input: {
        kind: "care",
        title: "救起",
        occurredAt: "2026-09-14T00:00:00.000Z",
        visibility: "public",
        shouldGenerateAdopterDrafts: true,
      },
    });
    expect(result.notificationDrafts.created).toBe(0);
  });

  test("an internal update saves without adopter drafts and warns", async () => {
    let inserted = false;
    const { service } = buildService({
      content: {},
      storyUpdate: {
        id: "u1",
        contentItemId: "c1",
        visibility: "internal",
        title: "救起",
        body: null,
        shouldGenerateAdopterDrafts: true,
      },
      recipients: [
        {
          adoptionCaseId: "a1",
          supporterId: "s1",
          name: "陳太",
          email: "adopter@example.test",
          phone: null,
        },
      ],
      insertNotificationDrafts: async () => {
        inserted = true;
      },
    });
    const result = await service.createStoryUpdate({
      actorUserId: "u1",
      contentId: "c1",
      input: {
        kind: "care",
        title: "救起",
        occurredAt: "2026-09-14T00:00:00.000Z",
        visibility: "internal",
        shouldGenerateAdopterDrafts: true,
      },
    });
    expect(result.id).toBeTruthy();
    expect(result.notificationDrafts.created).toBe(0);
    expect(result.notificationDrafts.warning).toBeTruthy();
    expect(inserted).toBe(false);
  });
});

describe("createContentService createUploadTarget", () => {
  test("requests a signed upload target for a path under the content item", async () => {
    const { repo } = createRepo();
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.createUploadTarget({
        actorUserId: "admin-user",
        contentId: "content-1",
        input: {
          objectPath: "content-1/checkup.jpg",
          mimeType: "image/jpeg",
          byteSize: 1024,
          storyUpdateId: null,
        },
      }),
    ).resolves.toEqual({ token: "upload-token", path: "content-1/checkup.jpg" });
  });

  test("rejects an internal story update before requesting a signed upload target", async () => {
    let calledCreateSignedUploadUrl = false;
    const { repo } = createRepo({
      getStoryUpdate: async () => ({ ...publicStoryUpdate, visibility: "internal" }),
      createSignedUploadUrl: async (objectPath) => {
        calledCreateSignedUploadUrl = true;
        return { token: "upload-token", path: objectPath };
      },
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.createUploadTarget({
        actorUserId: "admin-user",
        contentId: "content-1",
        input: {
          objectPath: "content-1/internal.jpg",
          mimeType: "image/jpeg",
          byteSize: 1024,
          storyUpdateId,
        },
      }),
    ).rejects.toThrow("Internal story updates cannot use public content media");
    expect(calledCreateSignedUploadUrl).toBe(false);
  });

  test("rejects an upload target for another content item's story update", async () => {
    const { repo } = createRepo({
      getStoryUpdate: async () => ({ ...publicStoryUpdate, contentItemId: "content-2" }),
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.createUploadTarget({
        actorUserId: "admin-user",
        contentId: "content-1",
        input: {
          objectPath: "content-1/foreign.jpg",
          mimeType: "image/jpeg",
          byteSize: 1024,
          storyUpdateId,
        },
      }),
    ).rejects.toThrow("Story update does not belong to this content item");
  });

  test("rejects an upload path that does not belong to the content item", async () => {
    const { repo } = createRepo();
    let calledCreateSignedUploadUrl = false;
    const spyRepo: ContentRepository = {
      ...repo,
      createSignedUploadUrl: async (objectPath) => {
        calledCreateSignedUploadUrl = true;
        return { token: "upload-token", path: objectPath };
      },
    };
    const spyService = createContentService({
      repo: spyRepo,
      publicBaseUrl: "https://example.test",
    });

    await expect(
      spyService.createUploadTarget({
        actorUserId: "admin-user",
        contentId: "content-1",
        input: {
          objectPath: "some-other-content-item/checkup.jpg",
          mimeType: "image/jpeg",
          byteSize: 1024,
        },
      }),
    ).rejects.toThrow("Upload path does not belong to this content item");
    expect(calledCreateSignedUploadUrl).toBe(false);
  });

  test("rejects a disallowed mime type", async () => {
    const { repo } = createRepo();
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.createUploadTarget({
        actorUserId: "admin-user",
        contentId: "content-1",
        input: {
          objectPath: "content-1/checkup.gif",
          mimeType: "image/gif",
          byteSize: 1024,
        },
      }),
    ).rejects.toThrow();
  });

  test("rejects an oversized file", async () => {
    const { repo } = createRepo();
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.createUploadTarget({
        actorUserId: "admin-user",
        contentId: "content-1",
        input: {
          objectPath: "content-1/checkup.jpg",
          mimeType: "image/jpeg",
          byteSize: 9 * 1024 * 1024,
        },
      }),
    ).rejects.toThrow();
  });
});

describe("createContentService listAdminContent", () => {
  test("forwards admin-only list filters to the repository", async () => {
    let received: unknown;
    const { repo } = createRepo({
      listAdminContent: async (input) => {
        received = input;
        return { items: [], total: 0 };
      },
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await service.listAdminContent({
      publishedFrom: "2026-01-01",
      publishedTo: "2026-12-31",
      mapVisibility: "on",
      hasUpdate: "yes",
      draftState: "draft",
    });

    expect(received).toMatchObject({
      publishedFrom: "2026-01-01",
      publishedTo: "2026-12-31",
      mapVisibility: "on",
      hasUpdate: "yes",
      draftState: "draft",
    });
  });

  test("computes summary totals with lightweight one-row total reads", async () => {
    const calls: unknown[] = [];
    const { repo } = createRepo({
      listAdminContent: async () => {
        throw new Error("summary must not build full content rows");
      },
      listAdminContentTotal: async (input) => {
        calls.push(input);
        return input.status === "published" ? 7 : input.type === "rescue_story" ? 5 : 3;
      },
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    const totals = await service.listAdminContentSummary({
      q: "cat",
      type: "event",
      status: "draft",
      page: 4,
      pageSize: 50,
    });

    expect(totals).toEqual({ published: 7, drafts: 3, rescueStories: 5 });
    expect(calls).toHaveLength(3);
    expect(calls[0]).toMatchObject({
      q: "cat",
      type: "event",
      status: "published",
      page: 1,
      pageSize: 1,
    });
    expect(calls[1]).toMatchObject({
      q: "cat",
      type: "event",
      status: "draft",
      page: 1,
      pageSize: 1,
    });
    expect(calls[2]).toMatchObject({
      q: "cat",
      type: "rescue_story",
      status: "draft",
      page: 1,
      pageSize: 1,
    });
  });

  test("uses one repository page read when the combined RPC is available", async () => {
    const calls: unknown[] = [];
    const { repo } = createRepo({
      listAdminContent: async () => {
        throw new Error("combined page read must not use the list-only path");
      },
      listAdminContentTotal: async () => {
        throw new Error("combined page read must not use separate total reads");
      },
      listAdminContentPage: async (input) => {
        calls.push(input);
        return {
          items: [],
          total: 4,
          summary: { published: 1, drafts: 2, rescueStories: 3 },
        };
      },
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.listAdminContentPage({
        q: "cat",
        type: "event",
        status: "draft",
        page: 4,
        pageSize: 50,
      }),
    ).resolves.toEqual({
      items: [],
      total: 4,
      summary: { published: 1, drafts: 2, rescueStories: 3 },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      q: "cat",
      type: "event",
      status: "draft",
      page: 4,
      pageSize: 50,
    });
  });
});

describe("createContentService searchLinks", () => {
  test("searchLinks delegates to the repository with a bounded limit", async () => {
    const searchLinks = mock(async () => [{ id: "a1", label: "Milo", sublabel: null }]);
    const { service } = buildService({ searchLinks });
    const result = await service.searchLinks({ linkedType: "animal", q: "mi", limit: 5 });
    expect(searchLinks).toHaveBeenCalledWith({ linkedType: "animal", q: "mi", limit: 5 });
    expect(result).toHaveLength(1);
  });
});

describe("social-copy PATCH audit atomicity — regression", () => {
  // BUG-06: fixed by 20261029180000_update_social_copy_with_audit.sql and the service routing
  // status-only changes through social_status and text/hashtag edits through the new RPC.
  test("BUG-06: PATCH social copy goes through an atomic *WithAudit write, never a bare updateSocialCopy", async () => {
    const updateSocialCopy = mock(async () => undefined);
    const updateSocialCopyStatusWithAudit = mock(async () => undefined);
    const { repo } = createRepo({
      updateSocialCopy,
      updateSocialCopyStatusWithAudit,
      insertAuditLog: async () => {
        throw new Error("audit insert failed");
      },
    });
    const handlers = createContentHandlers({
      requireContentAdmin: async () => ({
        id: "admin-row",
        authUserId: "11111111-2222-4333-8444-555555555555",
        email: "staff@example.com",
        role: "staff",
        status: "active",
      }),
      service: createContentService({ repo, publicBaseUrl: "https://example.test" }),
    });
    const logged = spyOn(console, "error").mockImplementation(() => {});

    try {
      await handlers.updateSocialCopyStatus({
        request: new Request("http://localhost/x", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status: "archived" }),
        }),
        params: { id: "55555555-5555-4555-8555-555555555555" },
      });
    } finally {
      logged.mockRestore();
    }

    // A non-atomic update followed by a failing audit insert leaves the change
    // applied but unaudited.
    expect(updateSocialCopy).not.toHaveBeenCalled();
  });

  const staff = {
    id: "admin-row",
    authUserId: "11111111-2222-4333-8444-555555555555",
    email: "staff@example.com",
    role: "staff" as const,
    status: "active" as const,
  };
  const patch = (body: unknown) =>
    new Request("http://localhost/x", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  test("BUG-06: editing social copy text goes through the atomic update_social_copy_with_audit path", async () => {
    const updateSocialCopy = mock(async () => undefined);
    const updateSocialCopyWithAudit = mock(async () => undefined);
    const insertAuditLog = mock(async () => undefined);
    const { repo } = createRepo({ updateSocialCopy, updateSocialCopyWithAudit, insertAuditLog });
    const handlers = createContentHandlers({
      requireContentAdmin: async () => staff,
      service: createContentService({ repo, publicBaseUrl: "https://example.test" }),
    });

    const response = await handlers.updateSocialCopyStatus({
      request: patch({ copyText: "新文案 🐾", hashtags: ["領養"] }),
      params: { id: "55555555-5555-4555-8555-555555555555" },
    });

    expect(response.status).toBe(200);
    expect(updateSocialCopyWithAudit).toHaveBeenCalledWith(
      "55555555-5555-4555-8555-555555555555",
      { copyText: "新文案 🐾", hashtags: ["領養"] },
      staff.authUserId,
    );
    expect(updateSocialCopy).not.toHaveBeenCalled();
    expect(insertAuditLog).not.toHaveBeenCalled();
  });

  test("BUG-06: an unknown social copy id is a 404, not a 500", async () => {
    const { repo } = createRepo({
      updateSocialCopyWithAudit: async () => {
        throw { code: "P0002", message: "social copy not found", details: null, hint: null };
      },
    });
    const handlers = createContentHandlers({
      requireContentAdmin: async () => staff,
      service: createContentService({ repo, publicBaseUrl: "https://example.test" }),
    });

    const response = await handlers.updateSocialCopyStatus({
      request: patch({ copyText: "x" }),
      params: { id: "55555555-5555-4555-8555-555555555555" },
    });

    expect(response.status).toBe(404);
  });
});

describe("BUG-66: outbound copy links to the published story and uses its published wording", () => {
  // The story was published as `lucky-rescue` with the reviewed wording; the draft row has since
  // been edited (new slug, title and summary) but not published again. The public page answers
  // only on the published slug and shows the published wording.
  const published: ContentDetail = {
    ...detail,
    slug: "lucky-rescue",
    status: "published",
    title: "Lucky 獲救",
    summary: "已審核的摘要。",
  };
  const editedDraft: ContentDetail = {
    ...detail,
    slug: "lucky-rescue-2026",
    status: "published",
    publishedSlug: "lucky-rescue",
    title: "未審核的新標題",
    summary: "未審核的新摘要。",
  };
  const neverPublished: ContentDetail = { ...editedDraft, status: "draft", publishedSlug: null };
  const staff = {
    id: "admin-1",
    authUserId: "11111111-2222-4333-8444-555555555555",
    email: "a@b.com",
    role: "staff" as const,
    status: "active" as const,
  };

  function publishedRepo(draft: ContentDetail) {
    const lookups: string[] = [];
    const created = createRepo({
      getAdminContent: async () => draft,
      getPublicContentBySlug: async (slug) => {
        lookups.push(slug);
        return slug === "lucky-rescue" ? published : null;
      },
    });
    return { ...created, lookups };
  }

  test("BUG-66: social copy links to the published slug with the published title and summary", async () => {
    const { repo, socialCopies, lookups } = publishedRepo(editedDraft);
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await service.generateSocialCopy({
      actorUserId: "admin-user",
      contentId: "content-1",
      input: {},
    });

    expect(lookups).toEqual(["lucky-rescue"]);
    const facebook = socialCopies.find((copy) => copy.platform === "facebook");
    expect(facebook?.copyText).toContain("詳情：https://example.test/stories/lucky-rescue");
    expect(facebook?.copyText).not.toContain("lucky-rescue-2026");
    expect(facebook?.copyText).toContain("Lucky 獲救");
    expect(facebook?.copyText).toContain("已審核的摘要。");
    for (const copy of socialCopies) expect(copy.copyText).not.toContain("未審核");
  });

  test("CMS-02: social copy quotes the published update, not a newer unpublished edit of it", async () => {
    const publishedUpdate: StoryUpdate = {
      ...publicStoryUpdate,
      title: "已審核的近況",
      body: "已審核的更新內容。",
    };
    const newerDraftEdit: StoryUpdate = {
      ...publicStoryUpdate,
      title: "未審核的近況",
      body: "未審核的更新內容。",
    };
    const { repo, socialCopies } = createRepo({
      getAdminContent: async () => editedDraft,
      getStoryUpdate: async () => newerDraftEdit,
      getPublicContentBySlug: async () => ({
        ...published,
        updates: [publishedUpdate],
      }),
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await service.generateSocialCopy({
      actorUserId: "admin-user",
      contentId: "content-1",
      input: { storyUpdateId },
    });

    const facebook = socialCopies.find((copy) => copy.platform === "facebook");
    expect(facebook?.copyText).toContain("最新近況：已審核的近況");
    expect(facebook?.copyText).toContain("已審核的更新內容。");
    expect(facebook?.copyText).not.toContain("未審核");
    expect(facebook?.storyUpdateId).toBe(storyUpdateId);
  });

  test("CMS-02: an update that is not in the published revision is refused with a coded 409", async () => {
    const { repo, socialCopies } = createRepo({
      getAdminContent: async () => editedDraft,
      getStoryUpdate: async () => publicStoryUpdate,
      // The published revision has no updates yet: the authoring update was added after it.
      getPublicContentBySlug: async () => published,
    });
    const handlers = createContentHandlers({
      requireContentAdmin: async () => staff,
      service: createContentService({ repo, publicBaseUrl: "https://example.test" }),
    });

    const response = await handlers.generateSocialCopy({
      request: new Request(
        "https://example.test/api/admin/content/44444444-4444-4444-8444-444444444444/social-copy",
        { method: "POST", body: JSON.stringify({ storyUpdateId }) },
      ),
      params: { id: "44444444-4444-4444-8444-444444444444" },
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: {
        code: "update_not_published",
        message: "Publish the story update before generating outbound copy",
      },
    });
    expect(socialCopies).toHaveLength(0);
  });

  test("CMS-02: the service refuses an update outside the published revision as a typed error", async () => {
    const { repo } = createRepo({
      getAdminContent: async () => editedDraft,
      getStoryUpdate: async () => publicStoryUpdate,
      // The public page serves a different update id, not the one the admin asked for.
      getPublicContentBySlug: async () => ({
        ...published,
        updates: [{ ...publicStoryUpdate, id: "55555555-5555-4555-8555-555555555555" }],
      }),
    });
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.generateSocialCopy({
        actorUserId: "admin-user",
        contentId: "content-1",
        input: { storyUpdateId },
      }),
    ).rejects.toBeInstanceOf(ContentUpdateNotPublishedError);
  });

  test("BUG-66: adopter notification drafts link to the published slug with the published title", async () => {
    const { repo, notificationDrafts } = publishedRepo(editedDraft);
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await service.generateNotificationDrafts({ actorUserId: "admin-user", storyUpdateId });

    expect(notificationDrafts.length).toBeGreaterThan(0);
    for (const draft of notificationDrafts) {
      expect(draft.body).toContain("詳情可查看：https://example.test/stories/lucky-rescue\n");
      expect(draft.body).toContain("Lucky 獲救");
      expect(`${draft.subject ?? ""}\n${draft.body}`).not.toContain("未審核");
    }
  });

  test("BUG-66: a never-published story refuses social copy with a coded 409", async () => {
    const { repo, socialCopies } = publishedRepo(neverPublished);
    const handlers = createContentHandlers({
      requireContentAdmin: async () => staff,
      service: createContentService({ repo, publicBaseUrl: "https://example.test" }),
    });

    const response = await handlers.generateSocialCopy({
      request: new Request(
        "https://example.test/api/admin/content/44444444-4444-4444-8444-444444444444/social-copy",
        { method: "POST", body: "{}" },
      ),
      params: { id: "44444444-4444-4444-8444-444444444444" },
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: {
        code: "not_published",
        message: "Publish the story before generating outbound copy",
      },
    });
    expect(socialCopies).toHaveLength(0);
  });

  test("BUG-66: a never-published story refuses adopter notification drafts", async () => {
    const { repo, notificationDrafts } = publishedRepo(neverPublished);
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.generateNotificationDrafts({ actorUserId: "admin-user", storyUpdateId }),
    ).rejects.toBeInstanceOf(ContentNotPublishedError);
    expect(notificationDrafts).toHaveLength(0);
  });

  test("BUG-66: a published slug the public page no longer serves (archived) is refused", async () => {
    const archived: ContentDetail = { ...editedDraft, status: "archived", publishedSlug: "gone" };
    const { repo, socialCopies } = publishedRepo(archived);
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    await expect(
      service.generateSocialCopy({ actorUserId: "admin-user", contentId: "content-1", input: {} }),
    ).rejects.toBeInstanceOf(ContentNotPublishedError);
    expect(socialCopies).toHaveLength(0);
  });

  test("BUG-66: saving an update with adopter drafts on an unpublished story says to publish first", async () => {
    const { repo, notificationDrafts } = publishedRepo(neverPublished);
    const service = createContentService({ repo, publicBaseUrl: "https://example.test" });

    const result = await service.createStoryUpdate({
      actorUserId: "admin-user",
      contentId: "content-1",
      input: {
        kind: "care",
        title: "近況",
        occurredAt: "2026-09-14T00:00:00.000Z",
        visibility: "public",
        shouldGenerateAdopterDrafts: true,
      },
    });

    expect(result.notificationDrafts.created).toBe(0);
    expect(result.notificationDrafts.warning).toBe(contentServerMessageText("storyNotPublished"));
    expect(notificationDrafts).toHaveLength(0);
  });
});
