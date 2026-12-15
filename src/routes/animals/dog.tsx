import { createFileRoute, defer, useRouter } from "@tanstack/react-router";
import { pageHead } from "@/lib/pageHead";
import { parseAnimalListingSearch } from "../../lib/publicAdoption/animalListingSearch";
import { parseSearchValidator } from "../../lib/parseSearchValidator";

import {
  AnimalListingError,
  AnimalListingPage,
  AnimalListingPending,
} from "../../components/site/AnimalListingPage";
import { getPublicAnimalListing } from "../../lib/animals/publicListing.functions";

const PAGE_SIZE = 15;

export const Route = createFileRoute("/animals/dog")({
  validateSearch: parseSearchValidator(parseAnimalListingSearch),
  // Server-rendered: the listing arrives with the first response instead of
  // after a browser round trip, and the projection filters before it paginates
  // so the total and the page count always agree (defect G-01).
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => ({
    listing: defer(
      getPublicAnimalListing({
        data: {
          type: "dog",
          page: deps.page,
          pageSize: PAGE_SIZE,
          ageFilter: deps.filter,
          genderFilter: deps.gender,
          q: deps.q,
          neutered: deps.neutered,
          suitability: deps.suitability,
        },
      }).then(
        (data) => ({ ok: true as const, data }),
        () => ({ ok: false as const }),
      ),
    ),
  }),
  head: () =>
    pageHead({
      title: "待領養狗狗",
      description:
        "查看目前可申請領養的狗狗，搜尋名字或編號，按生活需要縮窄結果，再了解牠們的需要。",
      path: "/animals/dog",
    }),
  pendingComponent: () => <AnimalListingPending species="dog" />,
  errorComponent: ListingError,
  component: ListingPage,
});

function ListingPage() {
  const { listing } = Route.useLoaderData();
  const { filter, gender, q, neutered, suitability } = Route.useSearch();

  return (
    <AnimalListingPage
      species="dog"
      listing={listing}
      pageSize={PAGE_SIZE}
      ageFilter={filter}
      genderFilter={gender}
      q={q}
      neutered={neutered}
      suitability={suitability}
    />
  );
}

function ListingError() {
  const router = useRouter();
  return <AnimalListingError species="dog" onRetry={() => router.invalidate()} />;
}
