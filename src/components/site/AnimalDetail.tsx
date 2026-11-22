import { Link } from "@tanstack/react-router";
import { animalStoryAnchor, type AnimalStoryCard } from "../../lib/content/storyConnections";
import { AnimalPhoto } from "./AnimalPhoto";
import { Cat, CheckCircle2, Dog } from "lucide-react";
import type { Animal, AgeFilter } from "../../types/animal";
import type { AnimalDetailSearch } from "../../lib/publicAdoption/animalListingSearch";
import { parseAgeFilter } from "../../types/animal";
import { jointAdoptionPartnerId } from "../../lib/publicAdoption/jointAdoption";
import { PublicDetailFrame } from "./PublicDetailFrame";
import { PublicStatusBadge } from "./PublicStatusBadge";
import { ShortlistActionButton } from "./ShortlistActionButton";

const AGE_GROUP_LABELS: Record<AgeFilter | "unknown", string> = {
  all: "",
  unknown: "未有記錄",
  bb: "幼年",
  adult: "成年",
  senior: "熟齡",
};

const updatedAtFormatter = new Intl.DateTimeFormat("zh-HK", {
  dateStyle: "long",
  timeZone: "Asia/Hong_Kong",
});

function formatUpdatedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return updatedAtFormatter.format(date);
}

interface AnimalDetailProps {
  animal: Animal & {
    relatedStories?: AnimalStoryCard[];
    jointAdoptionPartner?: { id: string; name: string } | null;
    oppositeProfile?: "cat" | "dog" | "sponsor";
  };
  intent?: "adoption" | "sponsorship";
  backHref: string;
  backLabel: string;
  backSearch?: AnimalDetailSearch;
}

export function AnimalDetail({
  animal,
  backHref,
  backLabel,
  backSearch,
  intent = "adoption",
}: AnimalDetailProps) {
  const TypeIcon = animal.type === "dog" ? Dog : Cat;
  const typeLabel = animal.type === "dog" ? "狗狗" : "貓貓";
  const profile = animal.public_profile;
  const relatedStories = animal.relatedStories ?? [];
  const introduction = animal.description?.trim() || profile?.story?.trim();
  const updatedAt = formatUpdatedAt(animal.updated_at);

  return (
    <PublicDetailFrame
      breadcrumbHref={backHref}
      breadcrumbLabel={backLabel}
      breadcrumbSearch={backSearch}
      panel={
        <>
          <div className="detail-status">
            <PublicStatusBadge tone="info" icon={CheckCircle2}>
              {intent === "sponsorship" ? "待助養" : "待領養"}
            </PublicStatusBadge>
            <span className="inline-flex items-center gap-1 text-sm text-[var(--color-text-muted)]">
              <TypeIcon className="h-4 w-4" aria-hidden="true" /> {typeLabel}
            </span>
          </div>
          <h1>{animal.name}</h1>
          {animal.name_en ? <p className="animal-english-name">{animal.name_en}</p> : null}
          <dl className="fact-list">
            {profile?.code ? (
              <div>
                <dt>編號</dt>
                <dd>{profile?.code || "未有記錄"}</dd>
              </div>
            ) : null}
            {profile?.birthday ? (
              <div>
                <dt>出生日期</dt>
                <dd>{profile?.birthday || "未有記錄"}</dd>
              </div>
            ) : null}
            {profile?.neutered !== null && profile?.neutered !== undefined ? (
              <div>
                <dt>絕育</dt>
                <dd>
                  {profile?.neutered === true
                    ? "已絕育"
                    : profile?.neutered === false
                      ? "未絕育"
                      : "未有記錄"}
                </dd>
              </div>
            ) : null}
            {profile?.suitability ? (
              <div>
                <dt>領養經驗</dt>
                <dd>
                  {profile?.suitability === "newbie"
                    ? "適合新手"
                    : profile?.suitability === "experienced"
                      ? "適合有經驗人士"
                      : "未有記錄"}
                </dd>
              </div>
            ) : null}
            {profile?.recordDate ? (
              <div>
                <dt>原始記錄日期</dt>
                <dd>{profile.recordDate}</dd>
              </div>
            ) : null}
            <div>
              <dt>性別</dt>
              <dd>{animal.gender === "male" ? "公" : "母"}</dd>
            </div>
            <div>
              <dt>年齡</dt>
              <dd>{animal.age}</dd>
            </div>
            {parseAgeFilter(animal.age) !== "unknown" ? (
              <div>
                <dt>年齡組別</dt>
                <dd>{AGE_GROUP_LABELS[parseAgeFilter(animal.age)]}</dd>
              </div>
            ) : null}
            {updatedAt ? (
              <div>
                <dt>資料更新</dt>
                <dd>{updatedAt}</dd>
              </div>
            ) : null}
          </dl>
          {intent === "adoption" && animal.type === "cat" && jointAdoptionPartnerId(animal.id) ? (
            animal.jointAdoptionPartner ? (
              <p className="mt-4">
                須與{" "}
                <Link
                  to="/animals/cat/$id"
                  params={{ id: animal.jointAdoptionPartner.id }}
                  search={backSearch}
                  className="font-bold underline"
                >
                  {animal.jointAdoptionPartner.name}
                </Link>
                一對領養。
              </p>
            ) : (
              <p className="mt-4">須一對領養。這對貓貓目前未能一起申請領養。</p>
            )
          ) : null}
          {intent !== "adoption" ||
          !jointAdoptionPartnerId(animal.id) ||
          animal.jointAdoptionPartner ? (
            <ShortlistActionButton intent={intent} animal={animal} />
          ) : null}
          {animal.oppositeProfile && (
            <div className="mt-3">
              <Link
                to={
                  animal.oppositeProfile === "sponsor"
                    ? "/sponsors/$id"
                    : animal.oppositeProfile === "dog"
                      ? "/animals/dog/$id"
                      : "/animals/cat/$id"
                }
                params={{ id: animal.id }}
                className="btn-secondary min-h-11"
              >
                {animal.oppositeProfile === "sponsor"
                  ? `查看${animal.name}的助養資料`
                  : `查看${animal.name}的領養資料`}
              </Link>
            </div>
          )}
        </>
      }
    >
      <AnimalPhoto animal={animal} detail />
      <section
        id={animalStoryAnchor}
        className="detail-story scroll-mt-28"
        aria-labelledby="animal-story-heading"
      >
        <p className="eyebrow">認識牠</p>
        <h2 id="animal-story-heading">救援與領養資料</h2>
        {introduction ? <p>{introduction}</p> : null}
        {relatedStories.length > 0 ? (
          <ul className="mt-4 space-y-4">
            {relatedStories.map((story) => (
              <li key={story.slug}>
                <Link
                  to="/stories/$slug"
                  params={{ slug: story.slug }}
                  className="font-bold text-[var(--color-primary)] underline underline-offset-4"
                >
                  {story.title}
                </Link>
                <p className="mt-1">{story.summary}</p>
              </li>
            ))}
          </ul>
        ) : null}
        {!introduction && !relatedStories.length ? (
          <p className="transparent-empty">暫未有更多公開介紹。</p>
        ) : null}
      </section>
      {(
        [
          ["性格", profile?.personality],
          ["照顧與健康需要", profile?.health],
          ...(intent === "sponsorship"
            ? ([
                ["助養用途", profile?.sponsorUse],
                ["近況", profile?.recentProgress],
              ] as const)
            : []),
          ["牠的故事", profile?.story?.trim() === introduction ? null : profile?.story],
        ] as const
      ).map(([title, text]) =>
        text ? (
          <section className="detail-story animal-profile-story" key={title}>
            <h2>{title}</h2>
            <p>{text}</p>
          </section>
        ) : null,
      )}
    </PublicDetailFrame>
  );
}
