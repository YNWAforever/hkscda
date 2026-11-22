import { publicDocumentDownloadPath } from "../../../lib/documents/downloadPath";
import type { DocumentLanguage } from "../../../lib/documents/types";
import type { KnowledgePost } from "../../../lib/knowledge/types";

const downloadLabels: Record<DocumentLanguage, string> = {
  "zh-HK": "下載繁體中文 PDF",
  en: "Download English PDF",
  bilingual: "下載中英雙語 PDF",
};

function isSafeDocumentUrl(url: string | undefined, assetId: string) {
  if (url === publicDocumentDownloadPath(assetId)) return true;
  try {
    return new URL(url ?? "").protocol === "https:";
  } catch {
    return false;
  }
}

function hasSafePairUrls({ destination }: KnowledgePost) {
  return (
    destination.kind !== "document_pair" ||
    (isSafeDocumentUrl(destination.zhHkUrl, destination.zhHkAssetId) &&
      isSafeDocumentUrl(destination.enUrl, destination.enAssetId))
  );
}

export function KnowledgeGrid({ posts }: { posts: KnowledgePost[] }) {
  const visiblePosts = posts.filter(hasSafePairUrls);
  if (visiblePosts.length === 0) {
    return (
      <p className="rounded-lg border border-[var(--color-border)] p-6 text-[var(--color-text-muted)]">
        暫未有已發佈的飼養知識資源。
      </p>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="飼養知識資源">
      {visiblePosts.map((post) => (
        <article
          key={post.id}
          className="flex h-full flex-col rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-soft"
        >
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wide text-[var(--color-primary)]">
              {post.topic}
            </p>
            <h2 className="text-xl font-bold text-[var(--color-panel)]">{post.title}</h2>
            <p className="text-sm leading-6 text-[var(--color-text-muted)]">{post.shortIntro}</p>
            {post.sourceName ? (
              <p className="text-xs font-semibold text-[var(--color-text-muted)]">
                資料來源：{post.sourceName}
              </p>
            ) : null}
          </div>
          <div className="mt-auto pt-4">
            {post.destination.kind === "document_pair" ? (
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={post.destination.zhHkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary inline-flex justify-center"
                >
                  中文版
                </a>
                <a
                  href={post.destination.enUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary inline-flex justify-center"
                >
                  English
                </a>
              </div>
            ) : (
              <a
                href={post.destination.url}
                hrefLang={
                  post.destination.kind === "document" && post.destination.language !== "bilingual"
                    ? post.destination.language
                    : undefined
                }
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary inline-flex w-full justify-center"
              >
                {post.destination.kind === "external"
                  ? "了解更多 / Read More"
                  : post.destination.language
                    ? downloadLabels[post.destination.language]
                    : "下載 PDF / Download PDF"}
              </a>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

export function KnowledgeGridSkeleton() {
  return (
    <div
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
      aria-live="polite"
      aria-label="Loading knowledge resources"
    >
      {[0, 1, 2].map((item) => (
        <div
          key={item}
          className="min-h-48 animate-pulse rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-offset)] p-5"
        >
          <span className="sr-only">Loading knowledge resources</span>
        </div>
      ))}
    </div>
  );
}
