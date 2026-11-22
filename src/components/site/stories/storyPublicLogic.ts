import { isSafePublicHref } from "../../../lib/content/publicHref";
import { PUBLIC_SITE_ORIGIN } from "../../../lib/publicOrigin";
import type { PublicStorySearch } from "../../../lib/content/publicStorySearch";
import type {
  AnimalStoryType,
  ContentType,
  RescuePublicStatus,
  RescueStoryProfile,
} from "../../../lib/content/types";

const REPORT_INDEX = "/report/audit";

export function publicStatusLabel(status: RescuePublicStatus) {
  const labels: Record<RescuePublicStatus, string> = {
    rescued: "已救援",
    medical_care: "醫療照護",
    foster_recovery: "暫托康復",
    ready_for_adoption: "準備領養",
    adopted: "已領養",
    sponsor_needed: "需要助養",
    closed: "已結案",
  };

  return labels[status];
}

type FilterableStory = {
  type: ContentType;
  storyProfile: Pick<RescueStoryProfile, "animalType" | "publicStatus" | "rescueRegion"> | null;
};

const animalTypeLabels: Record<AnimalStoryType, string> = {
  cat: "貓",
  dog: "狗",
  mixed: "貓狗",
  unknown: "未知",
};

export function animalTypeLabel(type: AnimalStoryType) {
  return animalTypeLabels[type];
}

const DEFAULT_STORY_CTA = { href: "/donate?purpose=medical", label: "支援醫療費用 ｜ 立即捐助" };

export function storyCta(story: { ctaLabel: string | null; ctaUrl: string | null }) {
  const href = story.ctaUrl?.trim();
  const label = story.ctaLabel?.trim();
  if (href && label && isSafePublicHref(href)) return { href, label };
  return DEFAULT_STORY_CTA;
}

export function reportAction(href: string | null) {
  const url = href?.trim();
  if (url && isSafePublicHref(url)) {
    const { pathname } = new URL(url, PUBLIC_SITE_ORIGIN);
    if (/^\/report\/(?:audit|adoption)\/?$|^\/api\/documents\/[^/]+\/?$|\.pdf$/i.test(pathname)) {
      return { href: url, label: "查看報告" };
    }
  }
  return { href: REPORT_INDEX, label: "查看年度報告列表" };
}

export function filterStoryCards<T extends FilterableStory>(
  stories: T[],
  filters: PublicStorySearch,
) {
  return stories.filter(
    ({ type, storyProfile }) =>
      type === "rescue_story" &&
      storyProfile !== null &&
      (!filters.animalType || storyProfile.animalType === filters.animalType) &&
      (!filters.publicStatus || storyProfile.publicStatus === filters.publicStatus) &&
      (!filters.rescueRegion || storyProfile.rescueRegion === filters.rescueRegion),
  );
}
