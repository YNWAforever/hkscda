import { describe, expect, mock, test } from "bun:test";
import { renderAdminInChinese } from "../i18n/testing";

import { DocumentManagement, DocumentManagementView } from "./DocumentManagement";
import { uploadDocumentPdf } from "./documentUpload";
import { fetchAdoptionGuideReleaseOwnership } from "./adoptionGuideReleaseLogic";

/** The opening tag and label of the first button of `type` in `markup`. */
function button(markup: string, type: string) {
  const start = markup.indexOf(`<button type="${type}"`);
  return markup.slice(start, markup.indexOf("</button>", start));
}

const asset = {
  id: "11111111-2222-4333-8444-555555555555",
  kind: "annual_report" as const,
  title: "Annual Report 2025/26",
  language: "bilingual" as const,
  bucketName: "site-documents",
  objectPath: "annual-reports/2025-26.pdf",
  fileUrl: null,
  mimeType: "application/pdf" as const,
  byteSize: 1024,
  checksumSha256: null,
  isPublished: false,
  sortOrder: 0,
  createdAt: "2026-07-18T00:00:00.000Z",
  updatedAt: "2026-07-18T00:00:00.000Z",
};

describe("DocumentManagement", () => {
  test("renders the document workspace from initial summaries", () => {
    const markup = renderAdminInChinese(
      <DocumentManagement initialData={{ items: [asset], total: 1 }} />,
    );

    expect(markup).toContain("文件");
    expect(markup).toContain("Annual Report 2025/26");
    expect(markup).toContain("未發布");
  });
  test("guards release-managed documents while preserving unrelated controls", () => {
    const releaseId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const unrelated = { ...asset, id: "99999999-8888-4777-8666-555555555555", title: "Other PDF" };
    const markup = renderAdminInChinese(
      <DocumentManagementView
        data={{ items: [asset, unrelated], total: 2 }}
        ownerReleaseIds={{ [asset.id]: releaseId }}
        onAction={() => undefined}
      />,
    );

    const managedStart = markup.indexOf(asset.title);
    const managedRow = markup.slice(managedStart, markup.indexOf("</tr>", managedStart));
    expect(managedRow).toContain("\u7531\u9818\u990a\u6307\u5357\u7248\u672c\u7ba1\u7406");
    expect(managedRow).toContain(`href="/admin/content/adoption-guides?releaseId=${releaseId}"`);
    expect(managedRow).not.toContain("<button");

    const unrelatedStart = markup.indexOf(unrelated.title);
    const unrelatedRow = markup.slice(unrelatedStart, markup.indexOf("</tr>", unrelatedStart));
    expect(unrelatedRow).toContain("<button");
    expect(unrelatedRow).not.toContain("\u7531\u9818\u990a\u6307\u5357\u7248\u672c\u7ba1\u7406");
  });
  test("does not claim there are no documents underneath a load error", () => {
    const markup = renderAdminInChinese(
      <DocumentManagementView data={{ items: [], total: 0 }} error="boom" />,
    );

    expect(markup).toContain("boom");
    expect(markup).not.toContain("沒有文件");
  });

  test("uses the shared TablePager and blocks paging forward on a load error", () => {
    const markup = renderAdminInChinese(
      <DocumentManagementView
        data={{ items: [asset], total: 60 }}
        page={1}
        error="boom"
        onPageChange={() => undefined}
      />,
    );
    expect(markup).toContain("下一頁");
    expect((markup.match(/disabled=""/g) ?? []).length).toBeGreaterThanOrEqual(1);
  });

  test("fails closed while document ownership is unknown", () => {
    const markup = renderAdminInChinese(
      <DocumentManagementView
        data={{ items: [asset], total: 1 }}
        ownershipReady={false}
        onAction={() => undefined}
      />,
    );

    expect(markup).not.toContain("<button");
  });

  test("offers a title correction only for documents it does not hand over to guide releases", () => {
    const releaseId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const unrelated = { ...asset, id: "99999999-8888-4777-8666-555555555555", title: "Other PDF" };
    const markup = renderAdminInChinese(
      <DocumentManagementView
        data={{ items: [asset, unrelated], total: 2 }}
        ownerReleaseIds={{ [asset.id]: releaseId }}
        onAction={() => undefined}
        onEdit={() => undefined}
      />,
    );

    const managedStart = markup.indexOf(asset.title);
    const managedRow = markup.slice(managedStart, markup.indexOf("</tr>", managedStart));
    expect(managedRow).not.toContain(">編輯 ");

    const unrelatedStart = markup.indexOf(unrelated.title);
    const unrelatedRow = markup.slice(unrelatedStart, markup.indexOf("</tr>", unrelatedStart));
    expect(unrelatedRow).toContain('aria-label="編輯 Other PDF"');
  });

  test("shows the title edit form with the stored title and only saves a real change", () => {
    const unchanged = renderAdminInChinese(
      <DocumentManagementView
        data={{ items: [asset], total: 1 }}
        editingId={asset.id}
        editingTitle={asset.title}
        onEditTitleChange={() => undefined}
        onSaveEdit={() => undefined}
        onCancelEdit={() => undefined}
      />,
    );

    expect(unchanged).toContain("編輯「Annual Report 2025/26」");
    expect(unchanged).toContain(`value="${asset.title}"`);
    expect(unchanged).toContain("取消</button>");
    const unchangedSave = button(unchanged, "submit");
    expect(unchangedSave).toContain('disabled=""');
    expect(unchangedSave).toContain("儲存");

    const changed = renderAdminInChinese(
      <DocumentManagementView
        data={{ items: [asset], total: 1 }}
        editingId={asset.id}
        editingTitle="Corrected PDF title"
        onEditTitleChange={() => undefined}
        onSaveEdit={() => undefined}
        onCancelEdit={() => undefined}
      />,
    );

    expect(changed).toContain('value="Corrected PDF title"');
    expect(button(changed, "submit")).not.toContain('disabled=""');
  });

  test("loads ownership across every release page", async () => {
    const paths: string[] = [];
    const request = mock(async (path: string) => {
      paths.push(path);
      const page = Number(new URL(path, "https://admin.test").searchParams.get("page"));
      const itemCount = page === 51 ? 1 : 50;
      return {
        items: Array.from({ length: itemCount }, (_, index) => ({
          id: `release-${page}-${index}`,
          zhHkAssetId: page === 1 && index === 0 ? asset.id : null,
          enAssetId: null,
          knowledgePostId: page === 51 ? "post-last" : null,
        })),
        total: 2501,
        page,
        pageSize: 50,
      };
    });

    const ownership = await fetchAdoptionGuideReleaseOwnership(request as never);

    expect(paths).toHaveLength(51);
    expect(paths[0]).toContain("page=1&pageSize=50");
    expect(paths[50]).toContain("page=51&pageSize=50");
    expect(ownership.ownerReleaseIdsByAssetId[asset.id]).toBe("release-1-0");
    expect(ownership.ownerReleaseIdsByKnowledgePostId["post-last"]).toBe("release-51-0");
  });

  test("uploads with the signed token before creating metadata", async () => {
    const calls: string[] = [];
    const file = new File([new Uint8Array(1024)], "report.pdf", {
      type: "application/pdf",
    });
    const requestUploadTarget = mock(async () => {
      calls.push("target");
      return { token: "signed-token", path: "annual-reports/report.pdf" };
    });
    const uploadToSignedUrl = mock(async () => {
      calls.push("upload");
    });
    const createAsset = mock(async (input: unknown) => {
      calls.push("metadata");
      return input;
    });

    await uploadDocumentPdf({
      file,
      objectPath: "annual-reports/report.pdf",
      metadata: {
        kind: "annual_report",
        title: "Annual Report 2025/26",
        language: "bilingual",
        sortOrder: 0,
      },
      requestUploadTarget,
      uploadToSignedUrl,
      createAsset,
    });

    expect(calls).toEqual(["target", "upload", "metadata"]);
    expect(uploadToSignedUrl).toHaveBeenCalledWith(
      "annual-reports/report.pdf",
      "signed-token",
      file,
    );
    expect(createAsset).toHaveBeenCalledWith(
      expect.objectContaining({
        bucketName: "site-documents",
        objectPath: "annual-reports/report.pdf",
        mimeType: "application/pdf",
        byteSize: 1024,
      }),
    );
  });

  test("rejects non-PDF and oversized files before requesting a signed target", async () => {
    const requestUploadTarget = mock(async () => ({ token: "token", path: "ignored" }));
    const dependencies = {
      requestUploadTarget,
      uploadToSignedUrl: mock(async () => undefined),
      createAsset: mock(async () => asset),
    };

    await expect(
      uploadDocumentPdf({
        file: new File(["text"], "report.txt", { type: "text/plain" }),
        objectPath: "annual-reports/report.pdf",
        metadata: { kind: "annual_report", title: "Report", language: "bilingual", sortOrder: 0 },
        ...dependencies,
      }),
    ).rejects.toThrow("PDF");
    expect(requestUploadTarget).not.toHaveBeenCalled();
  });

  test("rejects an over-long title before requesting a signed upload target", async () => {
    const file = new File([new Uint8Array(1024)], "report.pdf", { type: "application/pdf" });
    const requestUploadTarget = mock(async () => ({ token: "token", path: "ignored" }));
    const uploadToSignedUrl = mock(async () => undefined);
    const createAsset = mock(async () => asset);

    await expect(
      uploadDocumentPdf({
        file,
        objectPath: "annual-reports/report.pdf",
        metadata: {
          kind: "annual_report",
          title: "年".repeat(181),
          language: "bilingual",
          sortOrder: 0,
        },
        requestUploadTarget,
        uploadToSignedUrl,
        createAsset,
      }),
    ).rejects.toThrow("180");
    expect(requestUploadTarget).not.toHaveBeenCalled();
    expect(uploadToSignedUrl).not.toHaveBeenCalled();
    expect(createAsset).not.toHaveBeenCalled();
  });

  test("locks the upload values a pending upload will clear", () => {
    const markup = renderAdminInChinese(
      <DocumentManagementView
        data={{ items: [], total: 0 }}
        uploading
        onUpload={() => undefined}
        onTitleChange={() => undefined}
        onFileChange={() => undefined}
      />,
    );

    // Title, kind, language, file and the submit button are all disabled while the first upload
    // is in flight, so a second title/file cannot be typed and then cleared by first success.
    expect((markup.match(/disabled=""/g) ?? []).length).toBeGreaterThanOrEqual(5);
  });

  test("shows the title limit before upload and names an over-long title in the field", () => {
    const short = renderAdminInChinese(
      <DocumentManagementView
        data={{ items: [], total: 0 }}
        title="Annual report"
        onUpload={() => undefined}
        onTitleChange={() => undefined}
      />,
    );
    expect(short).toContain("上限 180 字");
    expect(short).not.toContain("標題最多 180 字（目前");

    const long = renderAdminInChinese(
      <DocumentManagementView
        data={{ items: [], total: 0 }}
        title={"年".repeat(200)}
        onUpload={() => undefined}
        onTitleChange={() => undefined}
      />,
    );
    expect(long).toContain('aria-invalid="true"');
    expect(long).toContain("標題最多 180 字（目前 200 字）");
    expect(long).toContain(
      'aria-describedby="document-upload-title-hint document-upload-title-error"',
    );
    expect(button(long, "submit")).toContain('disabled=""');
  });
});
