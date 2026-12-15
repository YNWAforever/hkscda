import { Await, Link, useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { AnimalGrid } from "./AnimalGrid";
import { PublicStateShell } from "./PublicStateShell";
import type {
  AgeFilter,
  Animal,
  GenderFilter,
  NeuteredFilter,
  SuitabilityFilter,
} from "../../types/animal";

export type AnimalListingSpecies = "cat" | "dog";
export type AnimalListingData = {
  animals: Animal[];
  total: number;
  page: number;
};
export type AnimalListingDeferredResult = { ok: true; data: AnimalListingData } | { ok: false };

const COPY: Record<AnimalListingSpecies, { title: string; label: string; lead: string }> = {
  cat: {
    title: "待領養貓貓",
    label: "貓",
    lead: "查看目前可申請領養的貓貓，搜尋名字或編號，按生活需要縮窄結果，再了解牠們的需要。",
  },
  dog: {
    title: "待領養狗狗",
    label: "狗",
    lead: "查看目前可申請領養的狗狗，搜尋名字或編號，按生活需要縮窄結果，再了解牠們的需要。",
  },
};

function SpeciesNav({ current }: { current: AnimalListingSpecies }) {
  return (
    <nav aria-label="選擇動物種類" className="species-nav">
      <Link to="/animals/cat" aria-current={current === "cat" ? "page" : undefined}>
        貓貓
      </Link>
      <Link to="/animals/dog" aria-current={current === "dog" ? "page" : undefined}>
        狗狗
      </Link>
    </nav>
  );
}

function ListingHero({ species }: { species: AnimalListingSpecies }) {
  const copy = COPY[species];
  return (
    <section className="page-hero animal-listing-hero">
      <div className="public-container page-hero-grid">
        <div className="page-hero-copy">
          <p className="eyebrow">領養動物</p>
          <h1>{copy.title}</h1>
          <p>{copy.lead}</p>
        </div>
        <SpeciesNav current={species} />
      </div>
    </section>
  );
}

function AnimalListingFrame({
  species,
  children,
}: {
  species: AnimalListingSpecies;
  children: ReactNode;
}) {
  return (
    <main>
      <ListingHero species={species} />
      <section className="section">
        <div className="public-container">{children}</div>
      </section>
    </main>
  );
}

function PendingResults({ species }: { species: AnimalListingSpecies }) {
  return (
    <>
      <div className="animal-grid" aria-hidden="true">
        {Array.from({ length: 8 }).map((_, index) => (
          <div className="skeleton-card" key={index}>
            <i className="skeleton-media" />
            <i className="skeleton-line" />
            <i className="skeleton-line" />
          </div>
        ))}
      </div>
      <p className="sr-only" role="status">
        正在載入{COPY[species].title}。
      </p>
    </>
  );
}

function ListingErrorPanel({
  species,
  onRetry,
}: {
  species: AnimalListingSpecies;
  onRetry: () => void;
}) {
  return (
    <PublicStateShell
      headingLevel={2}
      role="alert"
      title={"暫時未能載入" + COPY[species].title}
      description="系統未能取得目前的領養資料，請稍後再試。"
      action={
        <button type="button" onClick={onRetry} className="btn-primary min-h-11 px-5">
          再試一次
        </button>
      }
    />
  );
}

function DeferredListingError({ species }: { species: AnimalListingSpecies }) {
  const router = useRouter();
  return <ListingErrorPanel species={species} onRetry={() => router.invalidate()} />;
}

type AnimalListingCommonProps = {
  species: AnimalListingSpecies;
  pageSize: number;
  ageFilter: AgeFilter;
  genderFilter: GenderFilter;
  q?: string;
  neutered?: NeuteredFilter;
  suitability?: SuitabilityFilter;
};

type AnimalListingLoadedProps = AnimalListingCommonProps & AnimalListingData;
type AnimalListingDeferredProps = AnimalListingCommonProps & {
  listing: Promise<AnimalListingDeferredResult>;
};

/**
 * Shared by /animals/cat and /animals/dog so the two listings cannot drift.
 * Filtering and pagination happen in the listing projection before the page
 * renders, which is what keeps the total and the page count consistent (G-01).
 */
export function AnimalListingPage(
  props: AnimalListingLoadedProps,
): ReturnType<typeof AnimalListingFrame>;
export function AnimalListingPage(
  props: AnimalListingDeferredProps,
): ReturnType<typeof AnimalListingFrame>;
export function AnimalListingPage(props: AnimalListingLoadedProps | AnimalListingDeferredProps) {
  const {
    species,
    pageSize,
    ageFilter,
    genderFilter,
    q = "",
    neutered = "all",
    suitability = "all",
  } = props;
  if ("listing" in props) {
    return (
      <AnimalListingFrame species={species}>
        <Await promise={props.listing} fallback={<PendingResults species={species} />}>
          {(result) =>
            result.ok ? (
              <AnimalGrid
                animals={result.data.animals}
                total={result.data.total}
                page={result.data.page}
                ageFilter={ageFilter}
                genderFilter={genderFilter}
                q={q}
                neutered={neutered}
                suitability={suitability}
                pageSize={pageSize}
                animalLabel={COPY[species].label}
              />
            ) : (
              <DeferredListingError species={species} />
            )
          }
        </Await>
      </AnimalListingFrame>
    );
  }
  return (
    <AnimalListingFrame species={species}>
      <AnimalGrid
        animals={props.animals}
        total={props.total}
        page={props.page}
        ageFilter={ageFilter}
        genderFilter={genderFilter}
        q={q}
        neutered={neutered}
        suitability={suitability}
        pageSize={pageSize}
        animalLabel={COPY[species].label}
      />
    </AnimalListingFrame>
  );
}

export function AnimalListingPending({ species }: { species: AnimalListingSpecies }) {
  return (
    <AnimalListingFrame species={species}>
      <PendingResults species={species} />
    </AnimalListingFrame>
  );
}

export function AnimalListingError({
  species,
  onRetry,
}: {
  species: AnimalListingSpecies;
  onRetry: () => void;
}) {
  return (
    <main>
      <ListingHero species={species} />
      <ListingErrorPanel species={species} onRetry={onRetry} />
    </main>
  );
}
