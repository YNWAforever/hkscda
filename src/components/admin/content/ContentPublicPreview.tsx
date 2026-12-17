import { lazy, Suspense } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog";
import type { ContentDetail } from "../../../lib/content/types";
import { useAdminCopy } from "../i18n/copy";
import { timingReviewCopy } from "./timingReviewCopy";
import { isSafePublicHref } from "../../../lib/content/publicHref";
import {
  isPubliclyEligibleContent,
  publicContentState,
} from "../../../lib/content/publicationEligibility";
import { formatAdminDateTime } from "../i18n/format";
import { useAdminLanguage } from "../adminI18n";

const StoryDetail = lazy(() =>
  import("../../site/stories/StoryDetail").then((module) => ({ default: module.StoryDetail })),
);

export function ContentPublicPreview({
  content,
  open,
  onOpenChange,
  actions,
  restoreFocus,
  schedule,
  scheduleSaved,
}: {
  content: ContentDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions?: React.ReactNode;
  restoreFocus?: () => void;
  schedule?: React.ReactNode;
  scheduleSaved?: boolean;
}) {
  const copy = useAdminCopy(timingReviewCopy);
  const { language } = useAdminLanguage();
  const now = new Date();
  const status =
    content.status === "archived"
      ? copy.archived
      : content.contentClass === "demo"
        ? copy.hidden
        : content.status === "draft"
          ? copy.draft
          : publicContentState(content, now) === "upcoming"
            ? copy.willGoLive
            : copy.published;
  const liveHref =
    content.publishedSlug && isPubliclyEligibleContent(content, now, "detail")
      ? `/stories/${encodeURIComponent(content.publishedSlug)}`
      : null;
  const updates = content.updates.filter((update) => update.visibility === "public");
  const updateIds = new Set(updates.map((update) => update.id));
  const media = content.media.filter(
    (item) => item.storyUpdateId === null || updateIds.has(item.storyUpdateId),
  );
  const cover =
    media.find((item) => item.id === content.coverMediaId) ?? media.find((item) => item.isCover);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={copy.hidePreview}
        onCloseAutoFocus={
          restoreFocus
            ? (event) => {
                event.preventDefault();
                restoreFocus();
              }
            : undefined
        }
        className="max-h-[90dvh] w-[96vw] overflow-y-auto sm:max-w-5xl"
      >
        <DialogHeader>
          <DialogTitle>{copy.preview}</DialogTitle>
          <DialogDescription>{copy.previewNote}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 text-sm">
          <p>
            {status}
            {content.version !== undefined ? ` · ${copy.version(content.version)}` : null}
          </p>
          {content.effectiveFrom && (
            <p>{copy.starts(formatAdminDateTime(content.effectiveFrom, language))}</p>
          )}
          {content.effectiveUntil && (
            <p>{copy.ends(formatAdminDateTime(content.effectiveUntil, language))}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {actions}
            {liveHref && (
              <a
                href={liveHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center px-2 underline"
              >
                {copy.live}
              </a>
            )}
          </div>
        </div>
        {schedule}
        {scheduleSaved && <p role="status">{copy.scheduleSaved}</p>}
        {open && (
          <Suspense fallback={<p role="status">{copy.loading}</p>}>
            <div>
              <StoryDetail
                content={{
                  ...content,
                  coverImageUrl:
                    cover?.url ?? (content.coverMediaId ? null : content.coverImageUrl),
                  ctaUrl: isSafePublicHref(content.ctaUrl) ? content.ctaUrl : null,
                  media,
                  updates,
                }}
                related={[]}
                readOnly
              />
            </div>
          </Suspense>
        )}
      </DialogContent>
    </Dialog>
  );
}
